-- Optional: Mount the Google Sheet directly in BigQuery (Prado_BigQ, Metabase DB 5)
-- so Metabase can query STRON DCU field diagnostics live with zero ETL!
--
-- Prerequisites:
--   1. Share your "STRON DCU Field Diagnostics" Google Sheet (Viewer access) with the
--      BigQuery / Metabase service account email used by dashboard-395411.
--   2. Replace <YOUR_SHEET_URL> below with your Google Sheet URL and run in BigQuery Console.

CREATE OR REPLACE EXTERNAL TABLE `dashboard-395411.meterinstall_planning.stron_dcu_diagnostic_sessions`
OPTIONS (
  format = 'GOOGLE_SHEETS',
  uris = ['<YOUR_SHEET_URL>'],
  sheet_range = 'Sessions!A1:AZ',
  skip_leading_rows = 1
);

CREATE OR REPLACE EXTERNAL TABLE `dashboard-395411.meterinstall_planning.stron_dcu_diagnostic_polls`
OPTIONS (
  format = 'GOOGLE_SHEETS',
  uris = ['<YOUR_SHEET_URL>'],
  sheet_range = 'Polls!A1:P',
  skip_leading_rows = 1
);
