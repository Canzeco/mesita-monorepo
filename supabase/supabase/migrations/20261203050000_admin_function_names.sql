-- MESITA-5490 (backend refactor 3f): the Edge Functions this caller owns are named <caller>-<thing>-<verb>.
-- Every cron.job command that names one by its old name in quotes (the
-- keep-console-warm list) names the new one. Same jobs, same schedules. A
-- warm ping or two may 404 until the renamed functions deploy.
do $$
declare
  j record;
  renamed text;
begin
  for j in select jobid, command from cron.job where command like '%admin-web-%' loop
    renamed := j.command;
    renamed := replace(renamed, '''admin-web-get-activity-summary''', '''admin-activity-summary-get''');
    renamed := replace(renamed, '''admin-web-grant-admin''', '''admin-admin-grant''');
    renamed := replace(renamed, '''admin-web-revoke-admin''', '''admin-admin-revoke''');
    renamed := replace(renamed, '''admin-web-list-admins''', '''admin-admins-list''');
    renamed := replace(renamed, '''admin-web-check-api-health''', '''admin-api-health-check''');
    renamed := replace(renamed, '''admin-web-get-apify-usage''', '''admin-apify-usage-get''');
    renamed := replace(renamed, '''admin-web-list-app-feedback''', '''admin-app-feedback-list''');
    renamed := replace(renamed, '''admin-web-get-bill-offer-stats''', '''admin-bill-offer-stats-get''');
    renamed := replace(renamed, '''admin-web-get-call-cost''', '''admin-call-cost-get''');
    renamed := replace(renamed, '''admin-web-save-cashback-defaults''', '''admin-cashback-defaults-save''');
    renamed := replace(renamed, '''admin-web-get-config''', '''admin-config-get''');
    renamed := replace(renamed, '''admin-web-update-config''', '''admin-config-update''');
    renamed := replace(renamed, '''admin-web-reinstate-guest''', '''admin-consumer-reinstate''');
    renamed := replace(renamed, '''admin-web-list-consumers''', '''admin-consumers-list''');
    renamed := replace(renamed, '''admin-web-decide-credit-line''', '''admin-credit-line-decide''');
    renamed := replace(renamed, '''admin-web-grant-credit-line''', '''admin-credit-line-grant''');
    renamed := replace(renamed, '''admin-web-list-credit-lines''', '''admin-credit-lines-list''');
    renamed := replace(renamed, '''admin-web-reset-database''', '''admin-database-reset''');
    renamed := replace(renamed, '''admin-web-get-families''', '''admin-families-get''');
    renamed := replace(renamed, '''admin-web-repick-families''', '''admin-families-repick''');
    renamed := replace(renamed, '''admin-web-get-identity''', '''admin-identity-get''');
    renamed := replace(renamed, '''admin-web-list-logs''', '''admin-logs-list''');
    renamed := replace(renamed, '''admin-web-list-managers''', '''admin-members-list''');
    renamed := replace(renamed, '''admin-web-resolve-money-issue''', '''admin-money-issue-resolve''');
    renamed := replace(renamed, '''admin-web-list-money-issues''', '''admin-money-issues-list''');
    renamed := replace(renamed, '''admin-web-refund-payment''', '''admin-payment-refund''');
    renamed := replace(renamed, '''admin-web-create-place''', '''admin-place-create''');
    renamed := replace(renamed, '''admin-web-delete-place''', '''admin-place-delete''');
    renamed := replace(renamed, '''admin-web-enrich-place''', '''admin-place-enrich''');
    renamed := replace(renamed, '''admin-web-update-place-google''', '''admin-place-google-update''');
    renamed := replace(renamed, '''admin-web-set-place-listed''', '''admin-place-listed-set''');
    renamed := replace(renamed, '''admin-web-list-place-reports''', '''admin-place-reports-list''');
    renamed := replace(renamed, '''admin-web-update-place-reviews''', '''admin-place-reviews-update''');
    renamed := replace(renamed, '''admin-web-discover-places''', '''admin-places-discover''');
    renamed := replace(renamed, '''admin-web-search-places''', '''admin-places-search''');
    renamed := replace(renamed, '''admin-web-suggest-places''', '''admin-places-suggest''');
    renamed := replace(renamed, '''admin-web-register-pm-domains''', '''admin-pm-domains-register''');
    renamed := replace(renamed, '''admin-web-list-reservations''', '''admin-reservations-list''');
    renamed := replace(renamed, '''admin-web-list-security''', '''admin-security-list''');
    renamed := replace(renamed, '''admin-web-retry-settle''', '''admin-settle-retry''');
    renamed := replace(renamed, '''admin-web-build-visiting-hours''', '''admin-visiting-hours-build''');
    renamed := replace(renamed, '''admin-web-get-voucher-prices''', '''admin-voucher-prices-get''');
    renamed := replace(renamed, '''admin-web-get-voucher-sales''', '''admin-voucher-sales-get''');
    if renamed <> j.command then
      perform cron.alter_job(job_id := j.jobid, command := renamed);
    end if;
  end loop;
end $$;
