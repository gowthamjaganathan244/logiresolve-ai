#!/usr/bin/env bash
# Read-only report of what the app depends on. Prints key PATTERNS and attribute NAMES, never values
# or secrets. Run in AWS CloudShell and paste the output back:
#   bash inspect-aws.sh
set -euo pipefail
export AWS_PAGER=""
REGION=ap-southeast-2
API=18pvkex1t4
TABLE=logiresolve-dev-core
POOL=ap-southeast-2_36ZOu7T92
[[ "$(aws sts get-caller-identity --query Account --output text)" == "465078122271" ]] || { echo "wrong account" >&2; exit 1; }

echo "== DynamoDB $TABLE: item types (PK prefix | SK prefix | count | attribute names)"
aws dynamodb scan --region $REGION --table-name $TABLE --output json \
  | jq -r '.Items[] | [(.PK.S // "?" | sub("#.*"; "#")), (.SK.S // "?" | sub("#.*"; "#")), ([keys[]] | sort | join(","))] | @tsv' \
  | sort | uniq -c | sed 's/^/  /'

echo; echo "== API Gateway $API routes (path, methods, authorization)"
aws apigateway get-resources --region $REGION --rest-api-id $API --limit 500 --embed methods --output json \
  | jq -r '.items[] | select(.resourceMethods) | .path as $p | .resourceMethods | to_entries[] | "  \(.key) \($p)  auth=\(.value.authorizationType // "?")"' | sort -k2

echo; echo "== Stage v1"
aws apigateway get-stage --region $REGION --rest-api-id $API --stage-name v1 --query '[deploymentId,lastUpdatedDate]' --output text

echo; echo "== Lambdas (name, runtime, last modified)"
aws lambda list-functions --region $REGION --query "Functions[?starts_with(FunctionName,'logiresolve-dev')].[FunctionName,Runtime,LastModified]" --output text | sed 's/^/  /'

echo; echo "== Cognito web client auth flows and OAuth settings"
aws cognito-idp describe-user-pool-client --region $REGION --user-pool-id $POOL --client-id 2ggjef1a71qqam6pahq6tfcbsm \
  --query 'UserPoolClient.{flows:ExplicitAuthFlows,oauth:AllowedOAuthFlows,callbacks:CallbackURLs,secret:ClientSecret!=null}' --output json
echo "== Users and groups (usernames/emails only)"
for G in logiresolve-customers logiresolve-support-agents logiresolve-operations-leads logiresolve-administrators; do
  echo "  $G: $(aws cognito-idp list-users-in-group --region $REGION --user-pool-id $POOL --group-name $G --query 'Users[].Attributes[?Name==`email`].Value[]' --output text)"
done
echo "== MFA setting: $(aws cognito-idp get-user-pool-mfa-config --region $REGION --user-pool-id $POOL --query MfaConfiguration --output text)"
