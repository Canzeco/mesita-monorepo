-- MESITA-5491 (backend refactor 3g): the Edge Functions this caller owns are named <caller>-<thing>-<verb>.
-- Every cron.job command that names one by its old name in quotes (the
-- keep-console-warm list) names the new one. Same jobs, same schedules. A
-- warm ping or two may 404 until the renamed functions deploy.
do $$
declare
  j record;
  renamed text;
begin
  for j in select jobid, command from cron.job where command like '%business-web-%' loop
    renamed := j.command;
    renamed := replace(renamed, '''business-web-receive-cash''', '''business-cash-receive''');
    renamed := replace(renamed, '''business-web-request-credit-line''', '''business-credit-line-request''');
    renamed := replace(renamed, '''business-web-withdraw-credit-line''', '''business-credit-line-withdraw''');
    renamed := replace(renamed, '''business-web-invite-editor''', '''business-editor-invite''');
    renamed := replace(renamed, '''business-web-get-identity''', '''business-identity-get''');
    renamed := replace(renamed, '''business-web-sign-loyalty-cards-contract''', '''business-loyalty-cards-contract-sign''');
    renamed := replace(renamed, '''business-web-remove-member''', '''business-member-remove''');
    renamed := replace(renamed, '''business-web-transfer-owner''', '''business-owner-transfer''');
    renamed := replace(renamed, '''business-web-open-payment-dashboard''', '''business-payment-dashboard-open''');
    renamed := replace(renamed, '''business-web-start-payment-onboarding''', '''business-payment-onboarding-start''');
    renamed := replace(renamed, '''business-web-refund-payment''', '''business-payment-refund''');
    renamed := replace(renamed, '''business-web-set-payment''', '''business-payment-set''');
    renamed := replace(renamed, '''business-web-get-payments''', '''business-payments-get''');
    renamed := replace(renamed, '''business-web-call-place-code''', '''business-place-code-call''');
    renamed := replace(renamed, '''business-web-check-place-code''', '''business-place-code-check''');
    renamed := replace(renamed, '''business-web-create-place''', '''business-place-create''');
    renamed := replace(renamed, '''business-web-list-place-customers''', '''business-place-customers-list''');
    renamed := replace(renamed, '''business-web-enrich-place''', '''business-place-enrich''');
    renamed := replace(renamed, '''business-web-get-place-enrichment''', '''business-place-enrichment-get''');
    renamed := replace(renamed, '''business-web-find-place''', '''business-place-find''');
    renamed := replace(renamed, '''business-web-get-place''', '''business-place-get''');
    renamed := replace(renamed, '''business-web-update-place-google''', '''business-place-google-update''');
    renamed := replace(renamed, '''business-web-leave-place''', '''business-place-leave''');
    renamed := replace(renamed, '''business-web-set-place-listed''', '''business-place-listed-set''');
    renamed := replace(renamed, '''business-web-list-place-monitor''', '''business-place-monitor-list''');
    renamed := replace(renamed, '''business-web-get-place-payouts''', '''business-place-payouts-get''');
    renamed := replace(renamed, '''business-web-upload-place-photo''', '''business-place-photo-upload''');
    renamed := replace(renamed, '''business-web-reload-place-reviews''', '''business-place-reviews-reload''');
    renamed := replace(renamed, '''business-web-update-place''', '''business-place-update''');
    renamed := replace(renamed, '''business-web-get-place-views''', '''business-place-views-get''');
    renamed := replace(renamed, '''business-web-list-place-views-log''', '''business-place-views-log-list''');
    renamed := replace(renamed, '''business-web-get-premier''', '''business-premier-get''');
    renamed := replace(renamed, '''business-web-get-team''', '''business-team-get''');
    renamed := replace(renamed, '''business-web-decide-verification''', '''business-verification-decide''');
    renamed := replace(renamed, '''business-web-request-verification''', '''business-verification-request''');
    renamed := replace(renamed, '''business-web-list-verifications''', '''business-verifications-list''');
    renamed := replace(renamed, '''business-web-set-waiter''', '''business-waiter-set''');
    if renamed <> j.command then
      perform cron.alter_job(job_id := j.jobid, command := renamed);
    end if;
  end loop;
end $$;
