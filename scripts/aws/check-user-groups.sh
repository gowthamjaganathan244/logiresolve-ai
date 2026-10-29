#!/usr/bin/env bash
# Read-only: shows which Cognito groups an account is in, by email. Explains which roles the app will
# offer that account (it offers exactly the roles its groups grant).
#   bash check-user-groups.sh customer104@example.com
set -euo pipefail
export AWS_PAGER=""
REGION=ap-southeast-2
POOL=ap-southeast-2_36ZOu7T92
EMAIL=${1:?usage: bash check-user-groups.sh <email>}
[[ "$(aws sts get-caller-identity --query Account --output text)" == "465078122271" ]] || { echo "wrong account" >&2; exit 1; }
USERS=$(aws cognito-idp list-users --region $REGION --user-pool-id $POOL --filter "email = \"$EMAIL\"" \
  --query 'Users[].{username:Username,status:UserStatus,enabled:Enabled,customerId:Attributes[?Name==`custom:customer_id`]|[0].Value}' --output json)
echo "$USERS" | jq .
for u in $(echo "$USERS" | jq -r '.[].username'); do
  echo "Groups for $u:"
  aws cognito-idp admin-list-groups-for-user --region $REGION --user-pool-id $POOL --username "$u" --query 'Groups[].GroupName' --output text | tr '\t' '\n' | sed 's/^/   /'
done
echo
echo "The app offers one role per group above. To make this a customer-only account:"
echo "  aws cognito-idp admin-remove-user-from-group --region $REGION --user-pool-id $POOL --username <username> --group-name logiresolve-administrators"
echo "  (same for logiresolve-operations-leads and logiresolve-support-agents). The user must sign out and in again."
