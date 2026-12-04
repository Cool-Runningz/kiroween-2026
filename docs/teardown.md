# Teardown

> Written before the final deployment. The frontend is hosted on Vercel, not Amplify, so ignore the Amplify steps and delete the Vercel project instead.

**Do not run any of these steps until the demo period is over and you have decided to remove everything.** Nothing here has been run. The steps are written so you can follow them months from now without remembering the project.

Nothing in AWS deletes leftovers by itself. Anything you skip stays in your account and may keep costing money. When you finish, the Share links and the production site (`<app-name>.amplify.app`) stop working.

All commands use region `us-east-2` and the AWS CLI profile `kiro-agent` (a local label on your computer, not an AWS name). Sign in first with `aws login --profile kiro-agent`. Replace `<...>` placeholders yourself.

1. **Empty the app bucket first.** CloudFormation cannot delete a stack whose bucket still holds objects, and the stack delete fails. The template has no bucket output, so read the name from the stack's resources (never type a guessed name):

   ```bash
   aws cloudformation describe-stack-resource --stack-name floppygram --logical-resource-id FloppygramBucket \
     --query StackResourceDetail.PhysicalResourceId --output text --region us-east-2 --profile kiro-agent
   aws s3 rm s3://<bucket-name> --recursive --region us-east-2 --profile kiro-agent
   ```

2. **Delete the stack.** This removes the table, bucket, Lambda, API and the Lambda's role.

   ```bash
   sam delete --stack-name floppygram --region us-east-2 --profile kiro-agent
   ```

   If `sam delete` offers to delete the managed artifact stack, answer no here and do step 3 on purpose. (UNVERIFIED: the exact prompts.) Alternative: `aws cloudformation delete-stack --stack-name floppygram`, then wait for `DELETE_COMPLETE`.

3. **Managed SAM artifact stack `aws-sam-cli-managed-default`.** This is a separate stack with its own lifecycle. Deleting `floppygram` does not remove it.
   - Check first whether other SAM projects in this account and region use it (`aws cloudformation list-stacks --region us-east-2 --profile kiro-agent`). If so, leave it and write that down.
   - Otherwise empty its bucket, then delete the stack. The bucket is **versioned**, so `s3 rm` is not enough: delete every object version and every delete marker. Find the bucket name in the `SourceBucket` output of that stack, list with `aws s3api list-object-versions --bucket <managed-bucket>`, and remove each entry with `aws s3api delete-object --bucket <managed-bucket> --key <key> --version-id <id>`. Repeat the list until it shows no `Versions` and no `DeleteMarkers` (long lists are paged).
   - Then: `aws cloudformation delete-stack --stack-name aws-sam-cli-managed-default --region us-east-2 --profile kiro-agent`.

4. **Delete the Lambda log groups.** They can outlive the stack.

   ```bash
   aws logs describe-log-groups --log-group-name-prefix /aws/lambda/floppygram --query 'logGroups[].logGroupName' --region us-east-2 --profile kiro-agent
   aws logs delete-log-group --log-group-name <name> --region us-east-2 --profile kiro-agent
   ```

5. **Delete the Amplify app.** First `aws amplifygen3 integration list` to confirm the app has none (none are planned). Then:

   ```bash
   aws amplifygen3 app delete --app floppygram --yes
   ```

   Per the Amplify skill notes, this removes the app's environments and deployments, and each environment's IAM role if the CLI created it (a role it cannot delete is only a warning). It leaves the app's log groups. Then:
   - List `/aws/amplifygen3/floppygram` log groups with `aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3/floppygram --query 'logGroups[].logGroupName'` and delete each with `aws logs delete-log-group --log-group-name <name>`. (UNVERIFIED: what else the app delete leaves behind. Not observed.)
   - The CLI-created environment role (PowerUserAccess attached): look at `aws iam list-roles --query 'Roles[].RoleName'` for a role that Amplify created, and remove it only if it is still there. (UNVERIFIED: the role's name. Detach its policy before deleting the role.)
   - If you ever used the Vercel fallback, delete that Vercel project (Project settings, Delete) and revoke Vercel's access to GitHub.

6. **Billing alerts, if you want them gone.** Delete the AWS Budget named `Monthly Cost Budget` (console: Billing and Cost Management, Budgets). No CloudWatch billing alarm was created. If you made one later, delete it, and its SNS topic, in `us-east-1`.

7. **Stage B test leftovers.** There should be no stack named `fgtest-maskprobe-*` and no object versions under that prefix in the managed bucket (if you kept that bucket, check it). This is a placeholder check until the test is run or declined.

8. **The GitHub repository is not part of AWS teardown.** Delete or keep it separately.

### Confirm each is gone

Read-only. Each should show nothing for `floppygram`, or only `DELETE_COMPLETE`:

```bash
aws cloudformation list-stacks --region us-east-2 --profile kiro-agent --query 'StackSummaries[?contains(StackName, `floppygram`) || contains(StackName, `fgtest-maskprobe`) || contains(StackName, `aws-sam-cli-managed`)].[StackName,StackStatus]' --output text
aws dynamodb list-tables --region us-east-2 --profile kiro-agent
aws s3 ls --profile kiro-agent
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/floppygram --region us-east-2 --profile kiro-agent
aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3 --region us-east-2 --profile kiro-agent
aws amplifygen3 app list
aws iam list-roles --query 'Roles[].RoleName' --profile kiro-agent
```

Also check the Budgets console and, if you ever used it, the Vercel dashboard. The `amplifygen3` commands may need `--region us-east-2` (an app lives in the region it was created in).
