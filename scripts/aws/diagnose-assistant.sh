#!/usr/bin/env bash
# Read-only diagnosis of the AI assistant's "filtered" answers (aiAnswerFiltered=true).
# Downloads the deployed logiresolve-dev-assistant code into ./assistant-src (CloudShell only),
# prints the filter/guard logic and the recent log lines about it, and lists env var NAMES only.
# Run in AWS CloudShell:  bash diagnose-assistant.sh
# Then send back the printed output (it contains code and log text, no secrets: values of
# environment variables are not printed; check the output before sharing).
set -euo pipefail
export AWS_PAGER=""
REGION=ap-southeast-2
FN=logiresolve-dev-assistant
[[ "$(aws sts get-caller-identity --query Account --output text)" == "465078122271" ]] || { echo "wrong account" >&2; exit 1; }

echo "== Configuration"
aws lambda get-function-configuration --region $REGION --function-name $FN \
  --query '{runtime:Runtime,handler:Handler,timeout:Timeout,memory:MemorySize,envVarNames:keys(Environment.Variables || `{}`)}' --output json

rm -rf assistant-src && mkdir assistant-src
curl -s -o assistant-src/code.zip "$(aws lambda get-function --region $REGION --function-name $FN --query Code.Location --output text)"
(cd assistant-src && unzip -q -o code.zip && rm code.zip)
echo; echo "== Files"; (cd assistant-src && find . -name '*.py' -not -path '*/site-packages/*' -not -path '*/dist-packages/*' | head -30)

echo; echo "== Filter / conflict / fallback logic"
grep -rn -i -E "filter|conflict|fallback|caseStatusChecked|verifiedCases|aiAnswerFiltered|thinking|contradict" \
  --include='*.py' assistant-src | grep -v -E "site-packages|dist-packages" | head -80

echo; echo "== Handler source (first 400 lines)"
HANDLER_FILE=$(aws lambda get-function-configuration --region $REGION --function-name $FN --query Handler --output text | cut -d. -f1).py
sed -n 1,400p "assistant-src/$HANDLER_FILE" 2>/dev/null || echo "(handler file $HANDLER_FILE not found; see the file list)"

echo; echo "== Log lines about filtering, last 24 h"
aws logs filter-log-events --region $REGION --log-group-name /aws/lambda/$FN --start-time $(( ($(date +%s) - 86400) * 1000 )) \
  --filter-pattern '?filter ?Filter ?conflict ?fallback ?ERROR' --max-items 40 --query 'events[].message' --output text | cut -c1-400
