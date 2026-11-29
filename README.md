# Floppygram

## Local development

### Create the local DynamoDB table

1. Start DynamoDB Local (requires Docker):

   ```bash
   docker run --rm -p 8000:8000 amazon/dynamodb-local \
     -jar DynamoDBLocal.jar -sharedDb -inMemory
   ```

2. In another terminal, create the table (no AWS CLI needed):

   ```bash
   cd backend
   node scripts/create-local-table.mjs
   ```

   The script creates `FloppygramTable` (PK/SK, GSI1, GSI2, on-demand billing) at `http://localhost:8000`. It sets dummy credentials and region `us-east-1` if none are configured. Override the defaults with `DYNAMODB_LOCAL_ENDPOINT` or `TABLE_NAME`.

   The database is in-memory, so rerun the script each time DynamoDB Local restarts. Running it again against the same instance is safe: it reports that the table already exists and exits 0.
