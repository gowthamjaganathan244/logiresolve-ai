#!/usr/bin/env bash
# Creates one LogiResolve test user in the existing pool and adds it to ONE group. Email and
# password are typed privately at the prompts (not echoed, not stored, not in shell history).
# Run once per user in AWS CloudShell:
#   bash create-staff-user.sh agent      # logiresolve-support-agents
#   bash create-staff-user.sh lead       # logiresolve-operations-leads
#   bash create-staff-user.sh admin      # logiresolve-administrators
#   bash create-staff-user.sh customer   # logiresolve-customers (asks for custom:customer_id, e.g. CUST-104)
# The password is set as permanent (no forced change). Recommended: set up an authenticator app on
# first sign-in for staff (the login page supports MFA set-up if the pool requires it).
set -euo pipefail
export AWS_PAGER=""
REGION=ap-southeast-2
POOL=ap-southeast-2_36ZOu7T92
die() { echo "ERROR: $*" >&2; exit 1; }
[[ "$(aws sts get-caller-identity --query Account --output text)" == "465078122271" ]] || die "wrong AWS account"
case "${1:-}" in
  agent) GROUP=logiresolve-support-agents ;;
  lead) GROUP=logiresolve-operations-leads ;;
  admin) GROUP=logiresolve-administrators ;;
  customer) GROUP=logiresolve-customers ;;
  *) die "usage: $0 agent|lead|admin|customer" ;;
esac
read -r -p "Email for the new $1 user: " EMAIL
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || die "not an email address"
read -r -s -p "Password (min 8, upper, lower, number, symbol; hidden): " PW; echo
read -r -s -p "Repeat password: " PW2; echo
[[ "$PW" == "$PW2" ]] || die "passwords don't match"
ATTRS=(Name=email,Value="$EMAIL" Name=email_verified,Value=true)
if [[ "$1" == customer ]]; then
  read -r -p "custom:customer_id (e.g. CUST-104): " CID
  [[ "$CID" =~ ^CUST-[0-9]+$ ]] || die "customer IDs look like CUST-104"
  ATTRS+=(Name=custom:customer_id,Value="$CID")
fi
USERNAME=$(aws cognito-idp admin-create-user --region $REGION --user-pool-id $POOL --username "$EMAIL" \
  --user-attributes "${ATTRS[@]}" --message-action SUPPRESS --query User.Username --output text)
aws cognito-idp admin-set-user-password --region $REGION --user-pool-id $POOL --username "$USERNAME" --password "$PW" --permanent
unset PW PW2
aws cognito-idp admin-add-user-to-group --region $REGION --user-pool-id $POOL --username "$USERNAME" --group-name $GROUP
echo "Created $EMAIL (username $USERNAME) in $GROUP:"
aws cognito-idp admin-list-groups-for-user --region $REGION --user-pool-id $POOL --username "$USERNAME" --query 'Groups[].GroupName' --output text
