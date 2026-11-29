// Creates the Floppygram DynamoDB table in DynamoDB Local.
// Mirrors the FloppygramTable definition in backend/template.yaml.
//
// Usage (from backend/): node scripts/create-local-table.mjs
// Optional env overrides: DYNAMODB_LOCAL_ENDPOINT, TABLE_NAME

import { DynamoDBClient, CreateTableCommand } from "@aws-sdk/client-dynamodb";

const endpoint = process.env.DYNAMODB_LOCAL_ENDPOINT ?? "http://localhost:8000";
const tableName = process.env.TABLE_NAME ?? "FloppygramTable";

// DynamoDB Local ignores credentials, but the SDK requires some to be set.
const hasCredentials = Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

const client = new DynamoDBClient({
  endpoint,
  region: process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1",
  ...(hasCredentials ? {} : { credentials: { accessKeyId: "local", secretAccessKey: "local" } }),
});

console.log(`Creating table '${tableName}' at ${endpoint} ...`);

try {
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "PK", AttributeType: "S" },
        { AttributeName: "SK", AttributeType: "S" },
        { AttributeName: "GSI1PK", AttributeType: "S" },
        { AttributeName: "GSI2PK", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "PK", KeyType: "HASH" },
        { AttributeName: "SK", KeyType: "RANGE" },
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: "GSI1",
          KeySchema: [{ AttributeName: "GSI1PK", KeyType: "HASH" }],
          Projection: { ProjectionType: "ALL" },
        },
        {
          IndexName: "GSI2",
          KeySchema: [{ AttributeName: "GSI2PK", KeyType: "HASH" }],
          Projection: { ProjectionType: "ALL" },
        },
      ],
    }),
  );
  console.log(`Table '${tableName}' created.`);
} catch (err) {
  if (err?.name === "ResourceInUseException") {
    console.log(`Table '${tableName}' already exists.`);
  } else {
    const refused =
      err?.code === "ECONNREFUSED" ||
      err?.cause?.code === "ECONNREFUSED" ||
      err?.cause?.errors?.some?.((e) => e?.code === "ECONNREFUSED");
    const detail = err?.message || err?.name || String(err);
    console.error(`Failed to create table '${tableName}': ${refused ? "connection refused" : detail}`);
    if (refused) {
      console.error(
        `Could not connect to ${endpoint}. Is DynamoDB Local running? Start it with:\n` +
          "  docker run -d --rm --name floppygram-ddb-local -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -sharedDb -inMemory",
      );
    }
    process.exitCode = 1;
  }
} finally {
  client.destroy();
}
