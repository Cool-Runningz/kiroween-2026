#!/usr/bin/env bash
# Phase 3 local end-to-end journey: photos, notes, links, limits, save and delete.
#
# Usage: scripts/phase3-journey.sh [SAM_LOCAL_LOG_FILE]
#   API_URL                  base URL of the running API (default http://127.0.0.1:3000)
#   DYNAMODB_LOCAL_ENDPOINT  DynamoDB Local (default http://localhost:8000); used only
#                            by the lease-seeding helper in the delete-race step
#   TABLE_NAME               table name (default FloppygramTable)
#
# This script only calls the API, the signed S3 URLs it returns, and (for one
# step) DynamoDB Local. It does not start Docker, DynamoDB Local, MinIO, SAM
# Local, or Vite; start those first. It needs curl and node, and must run with
# the backend's node_modules installed (the lease helper imports
# @aws-sdk/client-dynamodb). No AWS credentials are used.
#
# If SAM_LOCAL_LOG_FILE is given, the script fails if an issued management
# token or the text "X-Amz-Signature" appears in it.
#
# Secrets: management tokens and signed URLs live only in shell variables and
# are handed to curl through a config read from stdin, so they are not in
# process arguments, not printed, and not written to disk. Temp files hold only
# response headers and test image bytes, and are removed on exit.
#
# Every GET /disks assertion goes through list_until, which retries a bounded
# number of times to tolerate GSI1 eventual consistency on real AWS.
#
# Limits of this script: it cannot list the S3 bucket, so "nothing left after
# delete" is checked by fetching previously issued download URLs (they must
# answer 404 once the object is gone). A forced HEAD 403 cannot be produced
# through the API; that case is covered by the unit tests and reported as SKIP.

set -u

API_URL="${API_URL:-http://127.0.0.1:3000}"
API_URL="${API_URL%/}"
LOG_FILE="${1:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

LIST_ATTEMPTS=10
LIST_SLEEP=0.5
LEASE_SECONDS=10     # seeded lease length for the delete-race step
DELETE_ATTEMPTS=60   # bounded wait for the lease (plus safety margin) to lapse
DELETE_SLEEP=1

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAILURES=0
STATUS=""
BODY=""
HDR_FILE="$WORK_DIR/headers.txt"

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }
skip() { echo "SKIP: $1"; }

check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ]; then
    pass "$1"
  else
    fail "$1 (expected '$2', got '$3')"
  fi
}

# jget <js-expression over d> [json]; reads $BODY unless json is given.
# Prints the value, or nothing if absent/invalid. JSON goes in on stdin.
jget() {
  local json="${2-$BODY}"
  printf '%s' "$json" | node -e '
    const fs = require("fs");
    let d;
    try { d = JSON.parse(fs.readFileSync(0, "utf8")); } catch { process.exit(0); }
    let v;
    try { v = eval(process.argv[1]); } catch { process.exit(0); }
    if (v !== undefined && v !== null) process.stdout.write(typeof v === "object" ? JSON.stringify(v) : String(v));
  ' "$1"
}

# Response header from the last request (case-insensitive name), CR stripped.
header_value() {
  grep -i "^$1:" "$HDR_FILE" 2>/dev/null | tail -n 1 | sed -e 's/^[^:]*:[[:space:]]*//' -e 's/\r$//'
}

# request <method> <path> <token-or-empty> [json-body]
# Sets STATUS and BODY; response headers go to $HDR_FILE. The token is passed
# to curl on stdin so it never appears in the process list.
request() {
  local method="$1" path="$2" token="$3" data="${4:-}"
  local args=(-sS -D "$HDR_FILE" -w '\n%{http_code}' -X "$method")
  if [ -n "$data" ]; then
    args+=(-H "Content-Type: application/json" --data "$data")
  fi
  local out
  out="$(
    {
      if [ -n "$token" ]; then printf 'header = "Authorization: Bearer %s"\n' "$token"; fi
      printf 'url = "%s%s"\n' "$API_URL" "$path"
    } | curl -K - "${args[@]}"
  )" || out=$'\n000'
  STATUS="${out##*$'\n'}"
  BODY="${out%$'\n'*}"
}

# s3_put <signed-url> <file> <content-type>; prints the HTTP status only.
# The URL goes in on stdin and stderr is discarded so the URL is never shown.
s3_put() {
  printf 'url = "%s"\n' "$1" |
    curl -K - -sS -o /dev/null -w '%{http_code}' -X PUT -H "Content-Type: $3" \
      --data-binary "@$2" 2>/dev/null || printf '000'
}

# s3_get <signed-url> <out-file>; prints the HTTP status only.
s3_get() {
  printf 'url = "%s"\n' "$1" |
    curl -K - -sS -o "$2" -w '%{http_code}' 2>/dev/null || printf '000'
}

# list_until <description> <token-or-empty> <expected-status> [js-condition over d]
# Retries GET /disks up to LIST_ATTEMPTS times, sleeping LIST_SLEEP seconds
# between attempts, until the status matches and the optional condition holds.
list_until() {
  local desc="$1" token="$2" want_status="$3" cond="${4:-true}"
  local attempt=1
  while :; do
    request GET /disks "$token"
    if [ "$STATUS" = "$want_status" ] && [ "$(jget "($cond) ? 'ok' : ''")" = "ok" ]; then
      pass "$desc"
      return 0
    fi
    if [ "$attempt" -ge "$LIST_ATTEMPTS" ]; then
      fail "$desc (status '$STATUS' after $attempt attempts)"
      return 1
    fi
    attempt=$((attempt + 1))
    sleep "$LIST_SLEEP"
  done
}

disk_body() { # disk_body <name>
  printf '{"name":"%s","creatorLabel":"Journey","colors":["classic-gray"],"labelStyle":"typewriter"}' "$1"
}

# new_disk <name>; creates a disk with $TOKEN and sets NEW_DISK (empty on failure).
new_disk() {
  request POST /disks "$TOKEN" "$(disk_body "$1")"
  NEW_DISK=""
  if [ "$STATUS" = "201" ]; then
    NEW_DISK="$(jget "d.diskId")"
  fi
  if [ -n "$NEW_DISK" ]; then
    pass "create disk '$1'"
  else
    fail "create disk '$1' (status '$STATUS')"
  fi
}

# upload_declare <disk> <name> <mime> <size>; sets UP_ID and UP_URL on 201.
upload_declare() {
  request POST "/disks/$1/files/uploads" "$TOKEN" \
    "$(printf '{"fileName":"%s","mimeType":"%s","sizeBytes":%s}' "$2" "$3" "$4")"
  UP_ID=""
  UP_URL=""
  if [ "$STATUS" = "201" ]; then
    UP_ID="$(jget "d.file.fileId")"
    UP_URL="$(jget "d.uploadUrl")"
  fi
}

# upload_and_confirm <description> <disk> <file> <mime> <name>
# Reserves, PUTs the bytes and confirms. Sets UP_ID, DL_URL (from the confirm
# response). Returns non-zero if any step fails.
upload_and_confirm() {
  local desc="$1" disk="$2" file="$3" mime="$4" name="$5" size
  size="$(wc -c < "$file" | tr -d ' ')"
  upload_declare "$disk" "$name" "$mime" "$size"
  if [ -z "$UP_ID" ] || [ -z "$UP_URL" ]; then
    fail "$desc: request upload returns 201 with a file id and upload URL (status '$STATUS')"
    return 1
  fi
  pass "$desc: request upload returns 201 with a file id and upload URL"
  check "$desc: reservation is reported as pending" "pending" "$(jget "d.file.uploadStatus")"
  check "$desc: PUT to the signed URL returns 200" "200" "$(s3_put "$UP_URL" "$file" "$mime")"
  request POST "/disks/$disk/files/uploads/$UP_ID/confirm" "$TOKEN"
  check "$desc: confirm returns 200" "200" "$STATUS"
  check "$desc: confirm reports committed" "committed" "$(jget "d.file.uploadStatus")"
  DL_URL="$(jget "d.file.downloadUrl")"
  [ "$STATUS" = "200" ]
}

# --- Preflight ---------------------------------------------------------------

command -v curl >/dev/null 2>&1 || { echo "FAIL: curl is required"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "FAIL: node is required"; exit 1; }
if [ -n "$LOG_FILE" ] && [ ! -r "$LOG_FILE" ]; then
  echo "FAIL: SAM Local log file not readable: $LOG_FILE"
  exit 1
fi

echo "Phase 3 journey against $API_URL"

# --- Test images (tiny, real files) -----------------------------------------

node -e '
  const fs = require("fs");
  const dir = process.argv[1];
  const files = {
    "a.jpg": "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "b.png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "c.webp": "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==",
  };
  for (const [name, b64] of Object.entries(files)) fs.writeFileSync(dir + "/" + name, Buffer.from(b64, "base64"));
' "$WORK_DIR" || { echo "FAIL: could not create test images"; exit 1; }
JPG="$WORK_DIR/a.jpg"; PNG="$WORK_DIR/b.png"; WEBP="$WORK_DIR/c.webp"
SIZE_PNG="$(wc -c < "$PNG" | tr -d ' ')"
SIZE_WEBP="$(wc -c < "$WEBP" | tr -d ' ')"

# --- Disk A: photos ----------------------------------------------------------

request POST /disks "" "$(disk_body "Phase 3 journey")"
check "POST /disks without token returns 201" "201" "$STATUS"
TOKEN="$(jget "d.managementToken")"
DISK="$(jget "d.diskId")"
if [ -z "$TOKEN" ] || [ -z "$DISK" ]; then
  fail "create response includes managementToken and diskId"
  echo "Cannot continue without a token and disk id."
  exit 1
fi
pass "create response includes managementToken and diskId"

upload_and_confirm "JPEG" "$DISK" "$JPG" "image/jpeg" "one.jpg"; JPG_ID="$UP_ID"; JPG_DL="$DL_URL"
upload_and_confirm "PNG" "$DISK" "$PNG" "image/png" "two.PNG"; PNG_ID="$UP_ID"; PNG_DL="$DL_URL"
upload_and_confirm "WebP" "$DISK" "$WEBP" "image/webp" "three.webp"; WEBP_ID="$UP_ID"; WEBP_DL="$DL_URL"

# A confirm repeated on a committed photo succeeds without a second effect.
if [ -n "$PNG_ID" ]; then
  request POST "/disks/$DISK/files/uploads/$PNG_ID/confirm" "$TOKEN"
  check "repeat confirm on a committed photo returns 200" "200" "$STATUS"
fi

# List shows the three photos with preview URLs that return the uploaded bytes.
request GET "/disks/$DISK/files" "$TOKEN"
check "GET files returns 200" "200" "$STATUS"
check "GET files lists three photos" "3" "$(jget "d.files.filter(f => f.type === 'photo' && f.uploadStatus === 'committed').length")"
check "GET files lists no pending uploads" "0" "$(jget "d.pendingUploads.length")"
if printf '%s' "$BODY" | grep -q -e 's3Key' -e 'confirmLease' -e '"PK"' -e '"SK"'; then
  fail "files response exposes no storage keys or lease fields"
else
  pass "files response exposes no storage keys or lease fields"
fi
for pair in "JPEG:$JPG_ID:$JPG" "PNG:$PNG_ID:$PNG" "WebP:$WEBP_ID:$WEBP"; do
  label="${pair%%:*}"; rest="${pair#*:}"; id="${rest%%:*}"; src="${rest#*:}"
  url="$(jget "(d.files.find(f => f.fileId === '$id') || {}).downloadUrl")"
  out="$WORK_DIR/preview-$label"
  if [ -n "$url" ] && [ "$(s3_get "$url" "$out")" = "200" ] && cmp -s "$src" "$out"; then
    pass "$label preview URL returns the uploaded bytes"
  else
    fail "$label preview URL returns the uploaded bytes"
  fi
done

# Type and size rejection: nothing is reserved and no URL is returned.
request POST "/disks/$DISK/files/uploads" "$TOKEN" '{"fileName":"x.gif","mimeType":"image/gif","sizeBytes":100}'
check "unsupported MIME type returns 400" "400" "$STATUS"
check "unsupported MIME type returns UNSUPPORTED_FILE_TYPE" "UNSUPPORTED_FILE_TYPE" "$(jget "d.code")"
request POST "/disks/$DISK/files/uploads" "$TOKEN" '{"fileName":"x.png","mimeType":"image/jpeg","sizeBytes":100}'
check "extension that does not match the type returns UNSUPPORTED_FILE_TYPE" "UNSUPPORTED_FILE_TYPE" "$(jget "d.code")"
request POST "/disks/$DISK/files/uploads" "$TOKEN" '{"fileName":"x.jpg","mimeType":"image/jpeg","sizeBytes":10485761}'
check "10 MB plus one byte returns 400" "400" "$STATUS"
check "10 MB plus one byte returns FILE_TOO_LARGE" "FILE_TOO_LARGE" "$(jget "d.code")"
if [ -z "$(jget "d.uploadUrl")" ]; then
  pass "rejected declaration returns no upload URL"
else
  fail "rejected declaration returns no upload URL"
fi

# HEAD of a missing key: confirm without uploading surfaces as UPLOAD_NOT_FOUND.
upload_declare "$DISK" "ghost.png" "image/png" "$SIZE_PNG"
GHOST_ID="$UP_ID"
if [ -n "$GHOST_ID" ]; then
  request POST "/disks/$DISK/files/uploads/$GHOST_ID/confirm" "$TOKEN"
  check "confirm with no uploaded object returns 409" "409" "$STATUS"
  check "confirm with no uploaded object returns UPLOAD_NOT_FOUND" "UPLOAD_NOT_FOUND" "$(jget "d.code")"
  request GET "/disks/$DISK/files" "$TOKEN"
  check "the unconfirmed reservation is listed as pending" "ok" \
    "$(jget "d.pendingUploads.some(p => p.fileId === '$GHOST_ID') ? 'ok' : ''")"
else
  fail "reserve an upload for the missing-object check (status '$STATUS')"
fi
skip "forced HEAD 403 to INTERNAL_ERROR cannot be produced through the API (covered by unit tests)"

# Cancel a pending upload (the reservation from above), then repeat it.
if [ -n "$GHOST_ID" ]; then
  request POST "/disks/$DISK/files/uploads/$GHOST_ID/cancel" "$TOKEN"
  check "cancel a pending upload returns 200" "200" "$STATUS"
  request POST "/disks/$DISK/files/uploads/$GHOST_ID/cancel" "$TOKEN"
  check "repeat cancel returns 200" "200" "$STATUS"
  request GET "/disks/$DISK/files" "$TOKEN"
  check "cancelled upload is no longer pending" "0" "$(jget "d.pendingUploads.length")"
fi
if [ -n "$PNG_ID" ]; then
  request POST "/disks/$DISK/files/uploads/$PNG_ID/cancel" "$TOKEN"
  check "cancel of a committed photo returns 409" "409" "$STATUS"
  check "cancel of a committed photo returns ALREADY_COMMITTED" "ALREADY_COMMITTED" "$(jget "d.code")"
fi

# Verification failure: PNG bytes uploaded under a JPEG declaration.
upload_declare "$DISK" "fake.jpg" "image/jpeg" "$SIZE_PNG"
if [ -n "$UP_ID" ] && [ -n "$UP_URL" ]; then
  FAKE_ID="$UP_ID"
  check "PUT of mismatched bytes returns 200" "200" "$(s3_put "$UP_URL" "$PNG" "image/jpeg")"
  request POST "/disks/$DISK/files/uploads/$FAKE_ID/confirm" "$TOKEN"
  check "confirm of bytes that do not match the declared type returns 400" "400" "$STATUS"
  check "confirm of mismatched bytes returns UPLOAD_INVALID" "UPLOAD_INVALID" "$(jget "d.code")"
  request GET "/disks/$DISK/files" "$TOKEN"
  check "failed verification leaves no pending upload" "0" "$(jget "d.pendingUploads.length")"
else
  fail "reserve an upload for the signature check (status '$STATUS')"
fi

# --- Notes and links ---------------------------------------------------------

request POST "/disks/$DISK/files" "$TOKEN" '{"type":"note","text":"Hello from the journey"}'
check "add note returns 201" "201" "$STATUS"
NOTE_ID="$(jget "d.file.fileId")"
request PUT "/disks/$DISK/files/$NOTE_ID" "$TOKEN" '{"text":"Edited note"}'
check "edit note returns 200" "200" "$STATUS"
NOTE_NEW_ID="$(jget "d.file.fileId")"
if [ -n "$NOTE_NEW_ID" ] && [ "$NOTE_NEW_ID" != "$NOTE_ID" ]; then
  pass "edit note returns a new file id"
else
  fail "edit note returns a new file id"
fi
check "edit note returns the new text" "Edited note" "$(jget "d.file.text")"
request PUT "/disks/$DISK/files/$NOTE_ID" "$TOKEN" '{"text":"Stale edit"}'
check "edit with the replaced note id returns 404" "404" "$STATUS"

request POST "/disks/$DISK/files" "$TOKEN" '{"type":"link","url":"https://example.com/a","label":"Example"}'
check "add link returns 201" "201" "$STATUS"
LINK_ID="$(jget "d.file.fileId")"
request PUT "/disks/$DISK/files/$LINK_ID" "$TOKEN" '{"url":"https://example.com/b","label":"Example two"}'
check "edit link returns 200" "200" "$STATUS"
LINK_NEW_ID="$(jget "d.file.fileId")"
check "edit link returns the new URL" "https://example.com/b" "$(jget "d.file.url")"
request POST "/disks/$DISK/files" "$TOKEN" '{"type":"link","url":"javascript:alert(1)","label":"Bad"}'
check "non-http link returns 400" "400" "$STATUS"

request GET "/disks/$DISK/files" "$TOKEN"
check "list shows the edited note and link, not the replaced ones" "ok" \
  "$(jget "(d.files.some(f => f.fileId === '$NOTE_NEW_ID') && d.files.some(f => f.fileId === '$LINK_NEW_ID') && !d.files.some(f => f.fileId === '$NOTE_ID' || f.fileId === '$LINK_ID')) ? 'ok' : ''")"

request DELETE "/disks/$DISK/files/$NOTE_NEW_ID" "$TOKEN"
check "remove note returns 200" "200" "$STATUS"
request DELETE "/disks/$DISK/files/$NOTE_NEW_ID" "$TOKEN"
check "repeat remove returns 404" "404" "$STATUS"
request DELETE "/disks/$DISK/files/$LINK_NEW_ID" "$TOKEN"
check "remove link returns 200" "200" "$STATUS"

# --- Remove a photo, then Save ----------------------------------------------

request DELETE "/disks/$DISK/files/$JPG_ID" "$TOKEN"
check "remove photo returns 200" "200" "$STATUS"
request GET "/disks/$DISK/files" "$TOKEN"
check "removed photo is gone from the working list" "0" "$(jget "d.files.filter(f => f.fileId === '$JPG_ID').length")"
check "two photos remain" "2" "$(jget "d.files.length")"

request GET "/disks/$DISK" "$TOKEN"
check "totalPublishedSize is 0 before Save" "0" "$(jget "d.totalPublishedSize")"
EXPECTED_SIZE=$((SIZE_PNG + SIZE_WEBP))
check "totalWorkingSize counts the two remaining photos" "$EXPECTED_SIZE" "$(jget "d.totalWorkingSize")"
check "pendingUploadCount is 0" "0" "$(jget "d.pendingUploadCount")"

request POST "/disks/$DISK/save" "$TOKEN" '{"expectedGeneration":0}'
check "Save returns 200" "200" "$STATUS"
check "Save returns publishedGeneration 1" "1" "$(jget "d.publishedGeneration")"
check "Save copies totalWorkingSize into totalPublishedSize" "$EXPECTED_SIZE" "$(jget "d.totalPublishedSize")"

list_until "GET /disks shows the saved size and generation for the photo disk" "$TOKEN" 200 \
  "d.disks.some(x => x.diskId === '$DISK' && x.publishedGeneration === 1 && x.totalPublishedSize === $EXPECTED_SIZE)"

# --- Disk B: capacity --------------------------------------------------------

new_disk "Capacity"
DISK_CAP="$NEW_DISK"
if [ -n "$DISK_CAP" ]; then
  for i in 1 2 3 4 5; do
    upload_declare "$DISK_CAP" "big$i.jpg" "image/jpeg" 10485760
    check "capacity: reservation $i of 10 MB (50 MB total) returns 201" "201" "$STATUS"
  done
  upload_declare "$DISK_CAP" "one-more.jpg" "image/jpeg" 1
  check "capacity: reservation past 50 MB returns 409" "409" "$STATUS"
  check "capacity: reservation past 50 MB returns DISK_FULL" "DISK_FULL" "$(jget "d.code")"
  request GET "/disks/$DISK_CAP" "$TOKEN"
  check "capacity: working size stays at exactly 50 MB" "52428800" "$(jget "d.totalWorkingSize")"
  check "capacity: five uploads are pending" "5" "$(jget "d.pendingUploadCount")"
  request POST "/disks/$DISK_CAP/save" "$TOKEN" '{"expectedGeneration":0}'
  check "capacity: Save with uploads pending returns 409" "409" "$STATUS"
fi

# --- Disk C: item limit ------------------------------------------------------

new_disk "Item limit"
DISK_LIM="$NEW_DISK"
if [ -n "$DISK_LIM" ]; then
  FILLED=0
  LAST_NOTE=""
  for i in $(seq 1 100); do
    request POST "/disks/$DISK_LIM/files" "$TOKEN" "{\"type\":\"note\",\"text\":\"Note $i\"}"
    if [ "$STATUS" = "201" ]; then
      FILLED=$((FILLED + 1))
      LAST_NOTE="$(jget "d.file.fileId")"
    fi
  done
  check "item limit: 100 notes were accepted" "100" "$FILLED"
  request POST "/disks/$DISK_LIM/files" "$TOKEN" '{"type":"note","text":"One too many"}'
  check "item limit: the 101st item returns 409" "409" "$STATUS"
  check "item limit: the 101st item returns ITEM_LIMIT_REACHED" "ITEM_LIMIT_REACHED" "$(jget "d.code")"
  upload_declare "$DISK_LIM" "extra.png" "image/png" "$SIZE_PNG"
  check "item limit: a photo reservation at 100 items returns ITEM_LIMIT_REACHED" "ITEM_LIMIT_REACHED" "$(jget "d.code")"
  if [ -n "$LAST_NOTE" ]; then
    request PUT "/disks/$DISK_LIM/files/$LAST_NOTE" "$TOKEN" '{"text":"Edited at the limit"}'
    check "item limit: editing a note at 100 items returns 200" "200" "$STATUS"
  fi
  request GET "/disks/$DISK_LIM" "$TOKEN"
  check "item limit: activeItemCount is 100" "100" "$(jget "d.activeItemCount")"
fi

# --- Disk D: delete races a confirmation -------------------------------------

new_disk "Delete race"
DISK_RACE="$NEW_DISK"
RACE_DL=""
RACE_OK=0
if [ -n "$DISK_RACE" ]; then
  if upload_and_confirm "race: committed photo" "$DISK_RACE" "$PNG" "image/png" "kept.png"; then
    RACE_DL="$DL_URL"
  fi
  upload_declare "$DISK_RACE" "paused.webp" "image/webp" "$SIZE_WEBP"
  PAUSED_ID="$UP_ID"
  if [ -n "$PAUSED_ID" ] && [ "$(s3_put "$UP_URL" "$WEBP" "image/webp")" = "200" ]; then
    # Hold an unexpired lease on the pending file, as a confirmation paused after
    # its claim would. This goes straight to DynamoDB Local.
    UNTIL_MS=$(( $(node -e 'process.stdout.write(String(Date.now()))') + LEASE_SECONDS * 1000 ))
    if (
      cd "$BACKEND_DIR" &&
      DISK_ID="$DISK_RACE" FILE_ID="$PAUSED_ID" UNTIL_MS="$UNTIL_MS" node --input-type=module -e '
        import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
        const client = new DynamoDBClient({
          endpoint: process.env.DYNAMODB_LOCAL_ENDPOINT ?? "http://localhost:8000",
          region: process.env.AWS_REGION ?? "us-east-1",
          credentials: { accessKeyId: "local", secretAccessKey: "local" },
        });
        try {
          await client.send(new UpdateItemCommand({
            TableName: process.env.TABLE_NAME ?? "FloppygramTable",
            Key: { PK: { S: "DISK#" + process.env.DISK_ID }, SK: { S: "FILE#" + process.env.FILE_ID } },
            UpdateExpression: "SET confirmLeaseId = :l, confirmLeaseUntil = :u",
            ConditionExpression: "attribute_exists(PK) AND uploadStatus = :p",
            ExpressionAttributeValues: { ":l": { S: "journey-lease" }, ":u": { N: process.env.UNTIL_MS }, ":p": { S: "pending" } },
          }));
        } catch (err) {
          console.error("lease seeding failed: " + (err?.name ?? "error"));
          process.exitCode = 1;
        } finally {
          client.destroy();
        }
      '
    ); then
      pass "race: seeded an unexpired lease on a pending upload"
      RACE_OK=1
    else
      fail "race: seeded an unexpired lease on a pending upload (is DynamoDB Local running?)"
    fi
  else
    fail "race: reserve and upload a second photo to pause"
  fi

  if [ "$RACE_OK" = "1" ]; then
    request POST "/disks/$DISK_RACE/files/uploads/$PAUSED_ID/cancel" "$TOKEN"
    check "race: cancel during a live lease returns 409" "409" "$STATUS"
    check "race: cancel during a live lease returns CONFIRMATION_IN_PROGRESS" "CONFIRMATION_IN_PROGRESS" "$(jget "d.code")"

    request DELETE "/disks/$DISK_RACE" "$TOKEN"
    check "race: DELETE while a lease is live returns 409" "409" "$STATUS"
    check "race: DELETE while a lease is live returns OPERATION_IN_PROGRESS" "OPERATION_IN_PROGRESS" "$(jget "d.code")"
    if [ -n "$(header_value retry-after)" ]; then
      pass "race: the 409 carries Retry-After"
    else
      fail "race: the 409 carries Retry-After"
    fi
    request GET "/disks/$DISK_RACE" "$TOKEN"
    check "race: a disk being deleted reads as 404" "404" "$STATUS"
    request POST "/disks/$DISK_RACE/files/uploads/$PAUSED_ID/confirm" "$TOKEN"
    check "race: a new confirm on the deleting disk returns 404" "404" "$STATUS"

    # The lease lapses (plus the safety margin); the repeated DELETE then completes.
    attempt=1
    while :; do
      request DELETE "/disks/$DISK_RACE" "$TOKEN"
      if [ "$STATUS" != "409" ] || [ "$attempt" -ge "$DELETE_ATTEMPTS" ]; then break; fi
      attempt=$((attempt + 1))
      sleep "$DELETE_SLEEP"
    done
    check "race: DELETE completes once the lease has lapsed" "200" "$STATUS"
    request DELETE "/disks/$DISK_RACE" "$TOKEN"
    check "race: repeat DELETE returns 404" "404" "$STATUS"
    if [ -n "$RACE_DL" ]; then
      check "race: the committed object is gone after DELETE" "404" "$(s3_get "$RACE_DL" "$WORK_DIR/gone")"
    fi
  fi
fi

# --- Delete sweeps every object ---------------------------------------------

request DELETE "/disks/$DISK" "$TOKEN"
check "DELETE of the photo disk returns 200" "200" "$STATUS"
request DELETE "/disks/$DISK" "$TOKEN"
check "repeat DELETE returns 404" "404" "$STATUS"
for pair in "JPEG (removed before Save):$JPG_DL" "PNG:$PNG_DL" "WebP:$WEBP_DL"; do
  label="${pair%%:*}"; url="${pair#*:}"
  if [ -n "$url" ]; then
    check "$label object is gone after DELETE" "404" "$(s3_get "$url" "$WORK_DIR/gone")"
  else
    fail "$label object is gone after DELETE (no download URL was captured)"
  fi
done

# Clean up the remaining disks (best effort, not asserted).
for d in "$DISK_CAP" "$DISK_LIM"; do
  if [ -n "$d" ]; then request DELETE "/disks/$d" "$TOKEN"; fi
done
list_until "GET /disks after deleting every disk returns 200 with empty disks" "$TOKEN" 200 \
  "Array.isArray(d.disks) && d.disks.length === 0"

# --- Secrets must not appear in SAM Local output -----------------------------

if [ -n "$LOG_FILE" ]; then
  if grep -F -q -e "$TOKEN" "$LOG_FILE"; then
    fail "SAM Local log does not contain an issued management token"
  else
    pass "SAM Local log does not contain an issued management token"
  fi
  if grep -q "X-Amz-Signature" "$LOG_FILE"; then
    fail "SAM Local log does not contain a signed URL"
  else
    pass "SAM Local log does not contain a signed URL"
  fi
else
  skip "no SAM Local log file given; token and signed-URL log checks not run"
fi

# --- Result ------------------------------------------------------------------

if [ "$FAILURES" -eq 0 ]; then
  echo "Journey result: PASS"
  exit 0
fi
echo "Journey result: FAIL ($FAILURES failed)"
exit 1
