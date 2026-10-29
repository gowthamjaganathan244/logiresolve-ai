#!/usr/bin/env bash
# Adds the two staff DETAIL routes the app uses for staff tracking and case detail:
#   GET /staff/shipments/{shipmentId}   (shipment + tracking events + cases)
#   GET /staff/cases/{caseId}           (case + audit + shipment + events)
# on a separate Node.js function, logiresolve-dev-staff-detail (code: aws/staff-api/index.mjs).
#
# It never modifies what already works:
#   - the deployed Python staff Lambda and its routes (GET /staff/shipments, /staff/cases, /staff/summary)
#     are left exactly as they are: existing methods are skipped, never re-pointed;
#   - the eight customer routes, the Cognito authorizer, AgentCore and the Knowledge Base aren't touched.
#
# Before changing anything (--apply) it saves a backup in ./staff-backup-<time>/:
#   the stage's API definition (OpenAPI export), the /staff resources and methods, and the code and
#   configuration of every Lambda currently behind /staff/*.
#
# Creates (only if missing):
#   IAM role    logiresolve-dev-staff-detail-role  (its own log group; DynamoDB Scan/Query/GetItem on logiresolve-dev-core; read only)
#   Lambda      logiresolve-dev-staff-detail       (Node.js 22, arm64, 512 MB, 15 s)
#   Resources   /staff/shipments/{shipmentId}, /staff/cases/{caseId} with GET, Cognito authorizer z6jhq5
#   Deployment  to stage v1 (publishes the API's current configuration; the plan lists every route first)
#
# Undo: bash deploy-staff-api.sh --rollback   (deletes only the two methods above and redeploys v1;
#       the function and role can then be deleted by hand)
#
# Usage in AWS CloudShell (upload this file and aws/staff-api/index.mjs to the same folder):
#   bash deploy-staff-api.sh             # plan only
#   bash deploy-staff-api.sh --apply     # back up, then add the two routes
#   bash deploy-staff-api.sh --rollback  # remove the two routes again
set -euo pipefail
export AWS_PAGER=""
REGION=ap-southeast-2
ACCOUNT_EXPECTED=465078122271
API=18pvkex1t4
AUTHORIZER=z6jhq5
STAGE=v1
TABLE=logiresolve-dev-core
FN=logiresolve-dev-staff-detail
ROLE=logiresolve-dev-staff-detail-role
SRC="${SRC:-$(dirname "$0")/index.mjs}"
MODE=plan
case "${1:-}" in --apply) MODE=apply ;; --rollback) MODE=rollback ;; "") ;; *) echo "unknown option $1" >&2; exit 1 ;; esac

die() { echo "ERROR: $*" >&2; exit 1; }
say() { echo "• $*" >&2; } # stderr: resource IDs are captured from stdout
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
[[ "$ACCOUNT" == "$ACCOUNT_EXPECTED" ]] || die "signed in to $ACCOUNT, expected $ACCOUNT_EXPECTED"
aws apigateway get-authorizer --region $REGION --rest-api-id $API --authorizer-id $AUTHORIZER --query name --output text >/dev/null \
  || die "authorizer $AUTHORIZER not found on API $API"
TABLE_ARN="arn:aws:dynamodb:$REGION:$ACCOUNT:table/$TABLE"

resource_id() { aws apigateway get-resources --region $REGION --rest-api-id $API --limit 500 --query "items[?path=='$1'].id | [0]" --output text; }
has_method() { [[ -n "$1" && "$1" != "None" ]] && aws apigateway get-method --region $REGION --rest-api-id $API --resource-id "$1" --http-method "$2" >/dev/null 2>&1; }
lambda_of() { # resource_id method → function name behind it, or empty
  aws apigateway get-integration --region $REGION --rest-api-id $API --resource-id "$1" --http-method "$2" --query uri --output text 2>/dev/null \
    | sed -n 's#.*:function:\([^/:]*\).*#\1#p'
}

echo "Routes on $API (method → Lambda):"
aws apigateway get-resources --region $REGION --rest-api-id $API --limit 500 --query 'items[].[id,path,join(`,`, keys(resourceMethods || `{}`))]' --output text \
  | sort -k2 | while read -r id path methods; do
    for m in ${methods//,/ }; do
      [[ "$m" == "OPTIONS" ]] && continue
      fn=$(lambda_of "$id" "$m"); rt=""
      [[ -n "$fn" ]] && rt=$(aws lambda get-function-configuration --region $REGION --function-name "$fn" --query Runtime --output text 2>/dev/null || true)
      printf '   %-7s %-36s %s %s\n' "$m" "$path" "${fn:-?}" "${rt:+($rt)}"
    done
  done

SHIP_ID=$(resource_id "/staff/shipments/{shipmentId}")
CASE_ID=$(resource_id "/staff/cases/{caseId}")

if [[ $MODE == rollback ]]; then
  for pair in "$SHIP_ID:/staff/shipments/{shipmentId}" "$CASE_ID:/staff/cases/{caseId}"; do
    rid=${pair%%:*}; path=${pair#*:}
    if has_method "$rid" GET && [[ "$(lambda_of "$rid" GET)" == "$FN" ]]; then
      aws apigateway delete-method --region $REGION --rest-api-id $API --resource-id "$rid" --http-method GET
      say "deleted GET $path"
    else
      say "GET $path isn't served by $FN; left alone"
    fi
  done
  aws apigateway create-deployment --region $REGION --rest-api-id $API --stage-name $STAGE --description "Remove staff detail routes" >/dev/null
  say "redeployed $STAGE. Optional: aws lambda delete-function --function-name $FN; delete role $ROLE"
  exit 0
fi

[[ -f "$SRC" ]] || die "index.mjs not found next to this script (or set SRC=path)"
echo
has_method "$SHIP_ID" GET && say "GET /staff/shipments/{shipmentId} already exists → skipped (not modified)" || say "GET /staff/shipments/{shipmentId}: will be added → $FN"
has_method "$CASE_ID" GET && say "GET /staff/cases/{caseId} already exists → skipped (not modified)" || say "GET /staff/cases/{caseId}: will be added → $FN"
say "Existing /staff routes and their Lambda: unchanged"
say "Lambda $FN: $(aws lambda get-function --region $REGION --function-name $FN >/dev/null 2>&1 && echo 'exists (code updated)' || echo 'will be created')"
say "Deployment to stage $STAGE"
if [[ $MODE == plan ]]; then echo; echo "Plan only. Re-run with --apply (a backup is saved first)."; exit 0; fi

# --- Backup (read only) ---
BK="staff-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BK"
aws apigateway get-export --region $REGION --rest-api-id $API --stage-name $STAGE --export-type oas30 \
  --parameters extensions='apigateway,authorizers' "$BK/api-$STAGE-oas30.json" >/dev/null
aws apigateway get-resources --region $REGION --rest-api-id $API --limit 500 --embed methods >"$BK/resources.json"
for fn in $(aws apigateway get-resources --region $REGION --rest-api-id $API --limit 500 --query "items[?starts_with(path,'/staff')].[id, join(' ', keys(resourceMethods || \`{}\`))]" --output text \
  | while read -r id ms; do for m in $ms; do lambda_of "$id" "$m"; done; done | sort -u); do
  aws lambda get-function-configuration --region $REGION --function-name "$fn" \
    --query '{name:FunctionName,runtime:Runtime,handler:Handler,role:Role,timeout:Timeout,memory:MemorySize,envVarNames:keys(Environment.Variables || `{}`)}' \
    --output json >"$BK/$fn-config.json"
  curl -s -o "$BK/$fn-code.zip" "$(aws lambda get-function --region $REGION --function-name "$fn" --query Code.Location --output text)"
  say "backed up $fn"
done
say "backup saved in ./$BK"

# --- IAM (least privilege, read only) ---
TRUST='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
POLICY=$(cat <<EOF
{"Version":"2012-10-17","Statement":[
 {"Sid":"Logs","Effect":"Allow","Action":["logs:CreateLogStream","logs:PutLogEvents"],"Resource":"arn:aws:logs:$REGION:$ACCOUNT:log-group:/aws/lambda/$FN:*"},
 {"Sid":"ReadCore","Effect":"Allow","Action":["dynamodb:Scan","dynamodb:Query","dynamodb:GetItem"],"Resource":"$TABLE_ARN"}
]}
EOF
)
if ! aws iam get-role --role-name $ROLE >/dev/null 2>&1; then
  aws iam create-role --role-name $ROLE --assume-role-policy-document "$TRUST" --tags Key=Project,Value=LogiResolve Key=Environment,Value=dev >/dev/null
  say "created role $ROLE"; NEW_ROLE=yes
fi
aws iam put-role-policy --role-name $ROLE --policy-name staff-detail-read --policy-document "$POLICY"
ROLE_ARN=$(aws iam get-role --role-name $ROLE --query Role.Arn --output text)

aws logs create-log-group --region $REGION --log-group-name /aws/lambda/$FN 2>/dev/null && say "created log group" || true
aws logs put-retention-policy --region $REGION --log-group-name /aws/lambda/$FN --retention-in-days 14

# --- Lambda (separate function; never the Python one) ---
TMP=$(mktemp -d); cp "$SRC" "$TMP/index.mjs"; (cd "$TMP" && zip -q fn.zip index.mjs)
if aws lambda get-function --region $REGION --function-name $FN >/dev/null 2>&1; then
  [[ "$(aws lambda get-function-configuration --region $REGION --function-name $FN --query Runtime --output text)" == nodejs* ]] \
    || die "$FN exists but isn't Node.js; refusing to overwrite it"
  aws lambda update-function-code --region $REGION --function-name $FN --zip-file "fileb://$TMP/fn.zip" >/dev/null
  say "updated $FN code"
else
  [[ "${NEW_ROLE:-}" == yes ]] && { say "waiting for the new role to propagate"; sleep 12; }
  aws lambda create-function --region $REGION --function-name $FN --runtime nodejs22.x --architectures arm64 \
    --handler index.handler --role "$ROLE_ARN" --zip-file "fileb://$TMP/fn.zip" --timeout 15 --memory-size 512 \
    --environment "Variables={TABLE_NAME=$TABLE}" --tags Project=LogiResolve,Environment=dev >/dev/null
  say "created $FN"
fi
aws lambda wait function-updated-v2 --region $REGION --function-name $FN 2>/dev/null || aws lambda wait function-active --region $REGION --function-name $FN
FN_ARN=$(aws lambda get-function --region $REGION --function-name $FN --query Configuration.FunctionArn --output text)
aws lambda add-permission --region $REGION --function-name $FN --statement-id apigw-staff-detail \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$API/*/GET/staff/*" >/dev/null 2>&1 && say "granted API Gateway invoke" || true
rm -rf "$TMP"

# --- Routes: add only what's missing ---
ensure_resource() { # path parent_path part
  local id; id=$(resource_id "$1")
  if [[ "$id" == "None" || -z "$id" ]]; then
    id=$(aws apigateway create-resource --region $REGION --rest-api-id $API --parent-id "$(resource_id "$2")" --path-part "$3" --query id --output text)
    say "created resource $1"
  fi
  echo "$id"
}
add_get() { # resource_id path param
  if has_method "$1" GET; then say "GET $2 exists; not modified"; return; fi
  aws apigateway put-method --region $REGION --rest-api-id $API --resource-id "$1" --http-method GET \
    --authorization-type COGNITO_USER_POOLS --authorizer-id $AUTHORIZER --request-parameters "method.request.path.$3=true" >/dev/null
  aws apigateway put-integration --region $REGION --rest-api-id $API --resource-id "$1" --http-method GET \
    --type AWS_PROXY --integration-http-method POST \
    --uri "arn:aws:apigateway:$REGION:lambda:path/2015-03-31/functions/$FN_ARN/invocations" >/dev/null
  say "added GET $2 → $FN"
}
[[ "$(resource_id /staff/shipments)" != "None" && "$(resource_id /staff/cases)" != "None" ]] || die "/staff/shipments or /staff/cases is missing; expected the existing staff API"
add_get "$(ensure_resource "/staff/shipments/{shipmentId}" /staff/shipments "{shipmentId}")" "/staff/shipments/{shipmentId}" shipmentId
add_get "$(ensure_resource "/staff/cases/{caseId}" /staff/cases "{caseId}")" "/staff/cases/{caseId}" caseId

DEP=$(aws apigateway create-deployment --region $REGION --rest-api-id $API --stage-name $STAGE \
  --description "Add staff detail routes ($FN)" --query id --output text)
say "deployed to $STAGE (deployment $DEP)"
echo
echo "Done. Next: bash verify-live.sh   (real Cognito token; checks every route)"
