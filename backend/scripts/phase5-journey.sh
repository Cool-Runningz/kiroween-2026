#!/usr/bin/env bash
# Phase 5 local end-to-end journey: sharing, the published view, Keep this
# downloads, revocation, regeneration and delete.
#
# Usage: scripts/phase5-journey.sh [SAM_LOCAL_LOG_FILE]
#   API_URL   base URL of the running API (default http://127.0.0.1:3000)
#
# This script only calls the API and the signed S3 URL it is given. It does not
# start Docker, DynamoDB Local, MinIO, SAM Local, or Vite; start those first
# (DynamoDB Local on 8000 with -sharedDb -inMemory, MinIO on 9000/9001, SAM
# Local on 3000 with SHARE_TOKEN_SECRET set in env.json). It needs curl and node.
# No AWS credentials are used.
#
# If SAM_LOCAL_LOG_FILE is given, the script fails if a management token, a
# sharing token, or the text "X-Amz-Signature" appears in it.
#
# Secrets: management tokens, sharing tokens and signed URLs live only in shell
# variables and are handed to curl through a config read from stdin, so they are
# not in process arguments, not printed, and not written to disk. Temp files
# hold only response headers and test image bytes, and are removed on exit.
#
# The first request after SAM Local starts can take many seconds (cold start),
# so curl timeouts are generous. Reads that depend on GSI2 (the share-token
# index) go through shared_until, which retries a bounded number of times to
# tolerate index lag on real AWS.

set -u

API_URL="${API_URL:-http://127.0.0.1:3000}"
API_URL="${API_URL%/}"
LOG_FILE="${1:-}"

CONNECT_TIMEOUT=10
MAX_TIME=120
POLL_ATTEMPTS=12
POLL_SLEEP=0.5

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

# request <method> <path> <token-or-empty> [json-body]
# Sets STATUS and BODY. The token goes to curl on stdin, never in arguments.
request() {
  local method="$1" path="$2" token="$3" data="${4:-}"
  local args=(-sS --connect-timeout "$CONNECT_TIMEOUT" --max-time "$MAX_TIME"
    -D "$HDR_FILE" -w '\n%{http_code}' -X "$method")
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
s3_put() {
  printf 'url = "%s"\n' "$1" |
    curl -K - -sS --connect-timeout "$CONNECT_TIMEOUT" --max-time "$MAX_TIME" \
      -o /dev/null -w '%{http_code}' -X PUT -H "Content-Type: $3" \
      --data-binary "@$2" 2>/dev/null || printf '000'
}

# s3_get <signed-url> <out-file> [header-file]; prints the HTTP status only.
s3_get() {
  local dump=()
  if [ -n "${3:-}" ]; then dump=(-D "$3"); fi
  printf 'url = "%s"\n' "$1" |
    curl -K - -sS --connect-timeout "$CONNECT_TIMEOUT" --max-time "$MAX_TIME" \
      ${dump[@]+"${dump[@]}"} -o "$2" -w '%{http_code}' 2>/dev/null || printf '000'
}

# shared_until <description> <token> <expected-status> [js-condition over d]
# Retries GET /shared/disk until the status matches and the condition holds.
shared_until() {
  local desc="$1" token="$2" want="$3" cond="${4:-true}" attempt=1
  while :; do
    request GET /shared/disk "$token"
    if [ "$STATUS" = "$want" ] && [ "$(jget "($cond) ? 'ok' : ''")" = "ok" ]; then
      pass "$desc"
      return 0
    fi
    if [ "$attempt" -ge "$POLL_ATTEMPTS" ]; then
      fail "$desc (status '$STATUS' after $attempt attempts)"
      return 1
    fi
    attempt=$((attempt + 1))
    sleep "$POLL_SLEEP"
  done
}

# --- Preflight ---------------------------------------------------------------

command -v curl >/dev/null 2>&1 || { echo "FAIL: curl is required"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "FAIL: node is required"; exit 1; }
if [ -n "$LOG_FILE" ] && [ ! -r "$LOG_FILE" ]; then
  echo "FAIL: SAM Local log file not readable: $LOG_FILE"
  exit 1
fi

echo "Phase 5 journey against $API_URL"

PNG="$WORK_DIR/b.png"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
' "$PNG" || { echo "FAIL: could not create the test image"; exit 1; }
SIZE_PNG="$(wc -c < "$PNG" | tr -d ' ')"

# --- Create a disk and add items --------------------------------------------

request POST /disks "" '{"name":"Phase 5 journey","creatorLabel":"Journey","colors":["classic-gray"],"labelStyle":"typewriter"}'
check "POST /disks returns 201" "201" "$STATUS"
TOKEN="$(jget "d.managementToken")"
DISK="$(jget "d.diskId")"
if [ -z "$TOKEN" ] || [ -z "$DISK" ]; then
  fail "create response includes managementToken and diskId"
  echo "Cannot continue without a token and disk id."
  exit 1
fi
pass "create response includes managementToken and diskId"

request POST "/disks/$DISK/files" "$TOKEN" '{"type":"note","text":"Original letter"}'
check "add note returns 201" "201" "$STATUS"
NOTE_ID="$(jget "d.file.fileId")"
request POST "/disks/$DISK/files" "$TOKEN" '{"type":"link","url":"https://example.com/phase5","label":"Example"}'
check "add link returns 201" "201" "$STATUS"

request POST "/disks/$DISK/files/uploads" "$TOKEN" \
  "$(printf '{"fileName":"my photo.png","mimeType":"image/png","sizeBytes":%s}' "$SIZE_PNG")"
check "request photo upload returns 201" "201" "$STATUS"
PHOTO_ID="$(jget "d.file.fileId")"
UP_URL="$(jget "d.uploadUrl")"
check "PUT to the signed upload URL returns 200" "200" "$(s3_put "$UP_URL" "$PNG" "image/png")"
UP_URL=""
request POST "/disks/$DISK/files/uploads/$PHOTO_ID/confirm" "$TOKEN"
check "confirm photo returns 200" "200" "$STATUS"

# --- Never shared, never saved ----------------------------------------------

request GET "/disks/$DISK/sharing" "$TOKEN"
check "GET sharing returns 200" "200" "$STATUS"
check "sharing starts off" "false" "$(jget "d.sharingEnabled")"
check "no link exists yet" "false" "$(jget "d.hasLink")"
check "disk is reported as never saved" "false" "$(jget "d.saved")"
check "sharing state has no token while off" "" "$(jget "d.sharingToken")"

request PUT "/disks/$DISK/sharing" "$TOKEN" '{"enabled":true}'
check "turning sharing on before the first Save returns 409" "409" "$STATUS"
check "turning sharing on before the first Save returns NOT_SAVED_YET" "NOT_SAVED_YET" "$(jget "d.code")"

request GET "/disks/$DISK/preview" "$TOKEN"
check "preview of a never-saved disk returns 409" "409" "$STATUS"

# --- Save, then share --------------------------------------------------------

request POST "/disks/$DISK/save" "$TOKEN" '{"expectedGeneration":0}'
check "first Save returns 200" "200" "$STATUS"
check "first Save returns publishedGeneration 1" "1" "$(jget "d.publishedGeneration")"

request GET "/disks/$DISK/preview" "$TOKEN"
check "preview works with sharing off after a Save" "200" "$STATUS"
check "preview shows three items" "3" "$(jget "d.files.length")"

request PUT "/disks/$DISK/sharing" "$TOKEN" '{"enabled":true}'
check "turning sharing on returns 200" "200" "$STATUS"
check "sharing is on" "true" "$(jget "d.sharingEnabled")"
SHARE1="$(jget "d.sharingToken")"
if [ -z "$SHARE1" ]; then
  fail "sharing on returns a sharing token"
  echo "Cannot continue without a sharing token."
  exit 1
fi
pass "sharing on returns a sharing token"

request GET "/disks/$DISK/sharing" "$TOKEN"
check "GET sharing returns the same token again" "yes" "$([ "$(jget "d.sharingToken")" = "$SHARE1" ] && echo yes || echo no)"
if printf '%s' "$BODY" | grep -q -e 'GSI2PK' -e 'SHARE#'; then
  fail "sharing response exposes no index keys"
else
  pass "sharing response exposes no index keys"
fi
check "sharing response is not cacheable" "yes" \
  "$(grep -qi '^cache-control:.*no-store' "$HDR_FILE" && echo yes || echo no)"

# --- Recipient read ----------------------------------------------------------

shared_until "recipient read returns 200 with three items" "$SHARE1" 200 "d.files.length === 3"
check "items are ordered photo, note, link" "photo,note,link" "$(jget "d.files.map(f => f.type).join(',')")"
check "published note text is the saved text" "Original letter" "$(jget "(d.files.find(f => f.type === 'note') || {}).text")"
if printf '%s' "$BODY" | grep -q -i -e 'managementToken' -e 'GSI' -e 's3Key' -e 'addedInGeneration' -e 'removedInGeneration' -e 'draft' -e '"PK"' -e '"SK"' -e 'confirmLease'; then
  fail "recipient view exposes no internal or draft fields"
else
  pass "recipient view exposes no internal or draft fields"
fi
PREVIEW_URL="$(jget "(d.files.find(f => f.type === 'photo') || {}).previewUrl")"
check "recipient photo preview URL returns the uploaded bytes" "yes" \
  "$([ -n "$PREVIEW_URL" ] && [ "$(s3_get "$PREVIEW_URL" "$WORK_DIR/preview.png")" = "200" ] && cmp -s "$PNG" "$WORK_DIR/preview.png" && echo yes || echo no)"
PREVIEW_URL=""

# --- Edits between saves are invisible --------------------------------------

request PUT "/disks/$DISK/files/$NOTE_ID" "$TOKEN" '{"text":"Edited letter"}'
check "edit note returns 200" "200" "$STATUS"
request POST "/disks/$DISK/files" "$TOKEN" '{"type":"note","text":"Second letter"}'
check "add second note returns 201" "201" "$STATUS"

request GET /shared/disk "$SHARE1"
check "recipient read still returns 200 after unsaved edits" "200" "$STATUS"
check "published view still has three items" "3" "$(jget "d.files.length")"
check "published note text is unchanged before Save" "Original letter" "$(jget "(d.files.find(f => f.type === 'note') || {}).text")"

request POST "/disks/$DISK/save" "$TOKEN" '{"expectedGeneration":1}'
check "second Save returns 200" "200" "$STATUS"
check "second Save returns publishedGeneration 2" "2" "$(jget "d.publishedGeneration")"

request GET /shared/disk "$SHARE1"
check "published view has four items after Save" "4" "$(jget "d.files.length")"
check "published view shows the edited note after Save" "ok" \
  "$(jget "(d.files.some(f => f.type === 'note' && f.text === 'Edited letter') && !d.files.some(f => f.text === 'Original letter')) ? 'ok' : ''")"

# --- Keep this download ------------------------------------------------------

request POST "/shared/files/$PHOTO_ID/download" "$SHARE1"
check "Keep this returns 200" "200" "$STATUS"
KEEP_URL="$(jget "d.url")"
check "Keep this returns a URL and an expiry" "yes" "$([ -n "$KEEP_URL" ] && [ -n "$(jget "d.expiresAt")" ] && echo yes || echo no)"
KEEP_HDR="$WORK_DIR/keep-headers.txt"
check "Keep this URL returns the photo bytes" "200" "$(s3_get "$KEEP_URL" "$WORK_DIR/keep.png" "$KEEP_HDR")"
check "Keep this bytes match the upload" "yes" "$(cmp -s "$PNG" "$WORK_DIR/keep.png" && echo yes || echo no)"
if grep -qi '^content-disposition:.*attachment' "$KEEP_HDR" 2>/dev/null; then
  pass "Keep this response is an attachment"
else
  skip "Keep this attachment header not visible from this S3 implementation"
fi
KEEP_URL=""

request POST "/shared/files/$NOTE_ID/download" "$SHARE1"
check "download of a note id returns 404" "404" "$STATUS"
request POST "/shared/files/not-a-file/download" "$SHARE1"
check "download of a malformed id returns 404" "404" "$STATUS"

# --- Turn off ----------------------------------------------------------------

request PUT "/disks/$DISK/sharing" "$TOKEN" '{"enabled":false}'
check "turning sharing off returns 200" "200" "$STATUS"
check "sharing is off" "false" "$(jget "d.sharingEnabled")"
check "no token is returned while off" "" "$(jget "d.sharingToken")"

request GET /shared/disk "$SHARE1"
check "recipient read with sharing off returns 410" "410" "$STATUS"
check "recipient read with sharing off returns LINK_OFF" "LINK_OFF" "$(jget "d.code")"
request POST "/shared/files/$PHOTO_ID/download" "$SHARE1"
check "download with sharing off returns 410" "410" "$STATUS"

request GET "/disks/$DISK/preview" "$TOKEN"
check "preview still works with sharing off" "200" "$STATUS"

# --- Turn back on, regenerate ------------------------------------------------

request PUT "/disks/$DISK/sharing" "$TOKEN" '{"enabled":true}'
check "turning sharing back on returns 200" "200" "$STATUS"
check "the link after off and on is the same link" "yes" "$([ "$(jget "d.sharingToken")" = "$SHARE1" ] && echo yes || echo no)"
shared_until "the same link works again" "$SHARE1" 200 "d.files.length === 4"

request POST "/disks/$DISK/sharing/regenerate" "$TOKEN"
check "regenerate returns 200" "200" "$STATUS"
SHARE2="$(jget "d.sharingToken")"
check "regenerate returns a different token" "yes" "$([ -n "$SHARE2" ] && [ "$SHARE2" != "$SHARE1" ] && echo yes || echo no)"
check "regenerate leaves sharing on" "true" "$(jget "d.sharingEnabled")"

shared_until "the new link opens the disk" "$SHARE2" 200 "d.files.length === 4"
request GET /shared/disk "$SHARE1"
check "the old link is refused with 404" "404" "$STATUS"
request POST "/shared/files/$PHOTO_ID/download" "$SHARE1"
check "download with the old link returns 404" "404" "$STATUS"

# Refusals are indistinguishable: unknown token, malformed token, old token.
request GET /shared/disk "$SHARE1"
OLD_BODY="$BODY"
request GET /shared/disk "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
UNKNOWN_BODY="$BODY"
check "unknown token returns 404" "404" "$STATUS"
request GET /shared/disk "short"
check "malformed token returns 404" "404" "$STATUS"
request GET /shared/disk ""
check "missing token returns 404" "404" "$STATUS"
check "old and unknown tokens get the same body" "yes" "$([ "$OLD_BODY" = "$UNKNOWN_BODY" ] && echo yes || echo no)"

request POST "/disks/$DISK/sharing/regenerate" "$SHARE2"
check "a sharing token cannot use creator routes" "yes" "$([ "$STATUS" = "401" ] || [ "$STATUS" = "404" ] && echo yes || echo no)"

# --- Delete ------------------------------------------------------------------

request DELETE "/disks/$DISK" "$TOKEN"
check "DELETE returns 200" "200" "$STATUS"
request GET /shared/disk "$SHARE2"
check "recipient read after delete returns 404" "404" "$STATUS"
request GET "/disks/$DISK/sharing" "$TOKEN"
check "sharing state after delete returns 404" "404" "$STATUS"

# --- Secrets must not appear in SAM Local output -----------------------------

if [ -n "$LOG_FILE" ]; then
  for pair in "management token:$TOKEN" "first sharing token:$SHARE1" "second sharing token:$SHARE2"; do
    label="${pair%%:*}"; value="${pair#*:}"
    if [ -z "$value" ]; then continue; fi
    if grep -F -q -e "$value" "$LOG_FILE"; then
      fail "SAM Local log does not contain the $label"
    else
      pass "SAM Local log does not contain the $label"
    fi
  done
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
