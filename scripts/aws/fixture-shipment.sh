#!/usr/bin/env bash
# Creates (or removes) a synthetic TEST shipment in the deployed LogiResolve table, for the
# state-changing tests (npm run test:aws with E2E_WRITE_SHIPMENT). Run it in AWS CloudShell
# (Sydney), which already has the AWS CLI, jq and your credentials.
#
#   bash fixture-shipment.sh create AU900001     # copy AU938472's shipment + event items to AU900001
#   bash fixture-shipment.sh show   AU900001     # list the fixture's items
#   bash fixture-shipment.sh delete AU900001     # delete items under SHIP#AU900001 marked isTestFixture
#   bash fixture-shipment.sh seed 5              # create AU900101..AU900105 with varied status, route and last scan
#   bash fixture-shipment.sh unseed 5            # delete those seeded fixtures again
#
# Seeded shipments copy AU938472's items like `create`, then change only attributes that already
# exist on its META item (status, origin, destination, lastLocation, lastScanAt, expectedDelivery),
# so no new field names are invented. They keep AU938472's customer (CUST-104), so they also show
# for that customer; set CUSTOMER_ID=CUST-200 to give them to another customer.
#
# Safety:
# - copies the real AU938472 items so the shape matches what the Lambdas read; only the ID changes;
# - every write is conditional (attribute_not_exists), so nothing is ever overwritten;
# - refuses AU938472 / AU938473 (documented demo records) and any other account or region;
# - delete only removes items under the fixture's own partition that carry isTestFixture=true.
#   Cases created by the tests live wherever the cases Lambda writes them and are NOT deleted here.
set -euo pipefail

ACTION="${1:-}"
NEW_ID="$(echo "${2:-}" | tr '[:lower:]' '[:upper:]')"
if [[ "$ACTION" == seed || "$ACTION" == unseed ]]; then
  COUNT="${2:-}"; [[ "$COUNT" =~ ^[1-9]$ ]] || { echo "ERROR: usage: $0 seed|unseed <1-9>" >&2; exit 1; }
  NEW_ID=AU900100
fi
SOURCE_ID="${SOURCE_ID:-AU938472}"
TABLE="${TABLE:-logiresolve-dev-core}"
REGION="${AWS_REGION:-ap-southeast-2}"
ACCOUNT_EXPECTED="465078122271"
export AWS_PAGER=""

die() { echo "ERROR: $*" >&2; exit 1; }
[[ "$ACTION" =~ ^(create|show|delete|seed|unseed)$ ]] || die "usage: $0 create|show|delete <SHIPMENT_ID> | seed|unseed <count>"
[[ "$NEW_ID" =~ ^AU[0-9]{6}$ ]] || die "shipment IDs look like AU900001 (AU + 6 digits)"
[[ "$NEW_ID" != "AU938472" && "$NEW_ID" != "AU938473" ]] || die "$NEW_ID holds documented demo cases; pick another ID (e.g. AU900001)"
[[ "$NEW_ID" != "$SOURCE_ID" ]] || die "new ID must differ from the source"
command -v jq >/dev/null || die "jq is required (CloudShell has it)"
[[ "$REGION" == "ap-southeast-2" ]] || die "region must be ap-southeast-2 (got $REGION)"
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
[[ "$ACCOUNT" == "$ACCOUNT_EXPECTED" ]] || die "signed in to account $ACCOUNT, expected $ACCOUNT_EXPECTED"

items_for() { # all items in the shipment's partition (META + events stored with it)
  aws dynamodb query --region "$REGION" --table-name "$TABLE" \
    --key-condition-expression "PK = :pk" --expression-attribute-values "{\":pk\":{\"S\":\"SHIP#$1\"}}" \
    --output json | jq -c '.Items[]'
}

# create_one ID [jq-overrides-for-META]: copy the source items to ID, tag as fixture, apply overrides to META only.
create_one() {
  local id=$1 overrides=${2:-'{}'} src n=0
  [[ -z "$(items_for "$id")" ]] || { echo "  SHIP#$id already exists; skipped"; return 0; }
  src="$(items_for "$SOURCE_ID")"
  [[ -n "$src" ]] || die "no items found for SHIP#$SOURCE_ID in $TABLE"
  while IFS= read -r item; do
    local new
    new="$(echo "$item" | jq -c --arg s "$SOURCE_ID" --arg n "$id" --arg oc "${OLD_CUSTOMER:-}" --arg nc "${CUSTOMER_ID:-}" --argjson o "$overrides" '
      walk(if type == "object" and has("S") and (.S|type) == "string"
           then .S |= (gsub($s; $n) | if $nc != "" and $oc != "" then gsub($oc; $nc) else . end) else . end)
      + {isTestFixture: {BOOL: true}}
      | if .SK.S == "META" then reduce ($o | to_entries[]) as $e (.; if has($e.key) and (.[$e.key] | has("S")) then .[$e.key].S = $e.value else . end) else . end')"
    aws dynamodb put-item --region "$REGION" --table-name "$TABLE" --item "$new" --condition-expression "attribute_not_exists(PK)" >/dev/null
    n=$((n + 1))
  done <<< "$src"
  echo "  created SHIP#$id ($n item(s)): $(items_for "$id" | jq -r 'select(.SK.S == "META") | [(.status.S // "?"), (.origin.S // ""), "→", (.destination.S // ""), "last scan", (.lastScanAt.S // "?")] | join(" ")')"
}

case "$ACTION" in
  seed)
    OLD_CUSTOMER="$(items_for "$SOURCE_ID" | jq -r 'select(.SK.S == "META") | .customerId.S // empty')"
    ago() { date -u -d "-$1 hours" +%Y-%m-%dT%H:%M:%SZ; }
    day() { date -u -d "$1 days" +%Y-%m-%d; }
    STATUSES=(IN_TRANSIT DELIVERY_EXCEPTION OUT_FOR_DELIVERY IN_TRANSIT DELAYED IN_TRANSIT DELIVERED IN_TRANSIT DELIVERY_EXCEPTION)
    ORIGINS=("Perth WA" "Brisbane QLD" "Adelaide SA" "Hobart TAS" "Darwin NT" "Sydney NSW" "Melbourne VIC" "Canberra ACT" "Gold Coast QLD")
    DESTS=("Sydney NSW" "Melbourne VIC" "Perth WA" "Brisbane QLD" "Adelaide SA" "Canberra ACT" "Hobart TAS" "Darwin NT" "Newcastle NSW")
    HOURS=(6 30 2 60 80 12 4 20 50)
    DUE=(1 -1 0 -2 -3 2 -1 3 0)
    echo "Seeding $COUNT shipment(s) from SHIP#$SOURCE_ID${CUSTOMER_ID:+ for $CUSTOMER_ID} (attributes not on the source META are left out):"
    for i in $(seq 1 "$COUNT"); do
      k=$((i - 1))
      O="$(jq -nc --arg st "${STATUSES[$k]}" --arg or "${ORIGINS[$k]}" --arg de "${DESTS[$k]}" --arg ls "$(ago "${HOURS[$k]}")" --arg ed "$(day "${DUE[$k]}")"         '{status:$st, origin:$or, destination:$de, lastLocation:($or + " depot"), lastScanAt:$ls, expectedDelivery:$ed}')"
      create_one "$(printf 'AU9001%02d' "$i")" "$O"
    done
    echo "Read them back: bash fixture-shipment.sh show AU900101   ·   in the app: /track/AU900101 or Ops → Monitoring"
    ;;
  unseed)
    for i in $(seq 1 "$COUNT"); do bash "$0" delete "$(printf 'AU9001%02d' "$i")" || true; done
    ;;
  show)
    items_for "$NEW_ID" | jq -c '{PK: .PK.S, SK: .SK.S, status: (.status.S // null), fixture: (.isTestFixture.BOOL // false)}'
    ;;

  create)
    [[ -z "$(items_for "$NEW_ID")" ]] || die "SHIP#$NEW_ID already has items; nothing changed (use another ID, or delete first)"
    SRC="$(items_for "$SOURCE_ID")"
    [[ -n "$SRC" ]] || die "no items found for SHIP#$SOURCE_ID in $TABLE"
    echo "Source SHIP#$SOURCE_ID has $(echo "$SRC" | wc -l | tr -d ' ') item(s):"
    echo "$SRC" | jq -r '"  " + .SK.S'
    N=0
    while IFS= read -r item; do
      # Replace the shipment ID in every string attribute (keys, shipmentId, GSI keys...), tag as fixture.
      NEW_ITEM="$(echo "$item" | jq -c --arg s "$SOURCE_ID" --arg n "$NEW_ID" \
        'walk(if type == "object" and has("S") and (.S|type) == "string" then .S |= gsub($s; $n) else . end)
         + {isTestFixture: {BOOL: true}}')"
      aws dynamodb put-item --region "$REGION" --table-name "$TABLE" --item "$NEW_ITEM" \
        --condition-expression "attribute_not_exists(PK)" >/dev/null
      N=$((N + 1))
      echo "  created $(echo "$NEW_ITEM" | jq -r '.PK.S + "  " + .SK.S')"
    done <<< "$SRC"
    echo "Done: $N item(s) for SHIP#$NEW_ID (same customer, status and scan time as $SOURCE_ID, no cases)."
    echo "Next, on your Mac:  E2E_WRITE_SHIPMENT=$NEW_ID npm run test:aws"
    ;;

  delete)
    ITEMS="$(items_for "$NEW_ID" | jq -c 'select(.isTestFixture.BOOL == true) | {PK, SK}')"
    [[ -n "$ITEMS" ]] || die "no fixture items under SHIP#$NEW_ID"
    while IFS= read -r key; do
      aws dynamodb delete-item --region "$REGION" --table-name "$TABLE" --key "$key" \
        --condition-expression "isTestFixture = :t" --expression-attribute-values '{":t":{"BOOL":true}}' >/dev/null
      echo "  deleted $(echo "$key" | jq -r '.PK.S + "  " + .SK.S')"
    done <<< "$ITEMS"
    ;;
esac
