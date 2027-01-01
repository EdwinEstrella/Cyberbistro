#!/usr/bin/env bash
set -e

# Disable MSYS path conversion on Windows for Docker paths
export MSYS_NO_PATHCONV=1

CONTAINER_NAME="cb-sqltest"

cleanup() {
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running."
  exit 1
fi

cleanup

echo "Starting Postgres 16 test container..."
docker run --rm -d --name "$CONTAINER_NAME" -e POSTGRES_PASSWORD=pg -p 55432:5432 postgres:16

echo "Waiting for Postgres to become ready..."
ready=0
for i in $(seq 1 30); do
  if docker exec "$CONTAINER_NAME" pg_isready -U postgres >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done

if [ "$ready" -ne 1 ]; then
  echo "Postgres failed to start within 30 seconds."
  exit 1
fi

echo "Copying test and migration files..."
docker exec "$CONTAINER_NAME" mkdir -p /workspace/supabase/migrations /workspace/test/sql
docker cp supabase/migrations/20260917210000_add-atomic-invoice-number-reservation.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20260917213000_add-invoice-number-reservation-v2.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261024130000_ecf_credit_notes.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261031120000_corporate_menu_links.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261031130000_corporate_menu_links_revoke_anon.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101090000_add_corporativo_plan.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101100000_menu_link_limits.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101110000_roster_and_credit_limit.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101120000_consolidated_invoice.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101130000_superadmin_tenant_overview.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101140000_superadmin_hardening.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261101150000_menus_closed_without_cycle.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261106140000_public_menu_calendar.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261106100000_credit_note_tenant_invoice_number.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261216120000_credit_note_cancels_original.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261110180000_public_menu_service.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261114210000_menu_delivery_orders.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261201190000_menu_modifier_groups.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261201200000_digital_menu_modifiers.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261231150000_company_orders_negative_dish_ids.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261221120000_delivery_category_surcharge.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261208150000_tenant_user_sales_access.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp test/sql/corporate_menu_links.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/superadmin_overview.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/superadmin_hardening.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/credit_notes.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/public_menu_calendar.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/public_menu_service.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/digital_menu_modifiers.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/delivery_category_surcharge.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp supabase/migrations/20261231120000_menu_sold_out_and_empty_calendar.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp test/sql/menu_sold_out_and_empty_calendar.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp supabase/migrations/20261231140000_digital_menu_own_prices.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp test/sql/digital_menu_own_prices.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/tenant_user_sales_access.test.sql "$CONTAINER_NAME":/workspace/test/sql/

docker exec "$CONTAINER_NAME" mkdir -p /workspace/test/sql/fixtures
docker cp supabase/migrations/20261228100000_rls_initplan_performance.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261228110000_atomic_checkout.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp supabase/migrations/20261228150000_retire_b_series.sql "$CONTAINER_NAME":/workspace/supabase/migrations/
docker cp test/sql/retire_b_series.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/fixtures/online_db.sql "$CONTAINER_NAME":/workspace/test/sql/fixtures/
docker cp test/sql/rls_initplan_performance.test.sql "$CONTAINER_NAME":/workspace/test/sql/
docker cp test/sql/atomic_checkout.test.sql "$CONTAINER_NAME":/workspace/test/sql/
for migration in 20260829160000_add-payroll-schema 20261231130000_charge_digital_orders 20261231135000_delivery_fee_line 20261231160000_payroll_online_expense_and_weekly; do
  docker cp "supabase/migrations/$migration.sql" "$CONTAINER_NAME":/workspace/supabase/migrations/
done
for suite in charge_digital_orders payroll_online; do
  docker cp "test/sql/$suite.test.sql" "$CONTAINER_NAME":/workspace/test/sql/
done

echo "Executing corporate menu links test suite..."
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -v ON_ERROR_STOP=1 -f test/sql/corporate_menu_links.test.sql

echo "Executing superadmin overview test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_superadmin_overview
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_superadmin_overview -v ON_ERROR_STOP=1 -f test/sql/superadmin_overview.test.sql

echo "Executing superadmin hardening test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_superadmin_hardening
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_superadmin_hardening -v ON_ERROR_STOP=1 -f test/sql/superadmin_hardening.test.sql

echo "Executing credit notes test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_credit_notes
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_credit_notes -v ON_ERROR_STOP=1 -f test/sql/credit_notes.test.sql

echo "Executing public menu calendar test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_public_menu_calendar
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_public_menu_calendar -v ON_ERROR_STOP=1 -f test/sql/public_menu_calendar.test.sql

echo "Executing public menu service test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_public_menu_service
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_public_menu_service -v ON_ERROR_STOP=1 -f test/sql/public_menu_service.test.sql

echo "Executing digital menu modifiers test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_digital_menu_modifiers
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_digital_menu_modifiers -v ON_ERROR_STOP=1 -f test/sql/digital_menu_modifiers.test.sql

echo "Executing delivery category surcharge test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_delivery_category_surcharge
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_delivery_category_surcharge -v ON_ERROR_STOP=1 -f test/sql/delivery_category_surcharge.test.sql

echo "Executing tenant user sales access test suite..."
docker exec "$CONTAINER_NAME" createdb -U postgres test_tenant_user_sales_access
docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d test_tenant_user_sales_access -v ON_ERROR_STOP=1 -f test/sql/tenant_user_sales_access.test.sql

for suite in rls_initplan_performance atomic_checkout retire_b_series menu_sold_out_and_empty_calendar digital_menu_own_prices charge_digital_orders payroll_online; do
  echo "Executing $suite test suite..."
  docker exec "$CONTAINER_NAME" createdb -U postgres "test_$suite"
  docker exec -w /workspace -i "$CONTAINER_NAME" psql -U postgres -d "test_$suite" -v ON_ERROR_STOP=1 -f "test/sql/$suite.test.sql"
done

echo "SQL test suite completed successfully."
