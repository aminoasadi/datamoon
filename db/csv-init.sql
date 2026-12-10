CREATE ROLE datamoon_csv_writer LOGIN PASSWORD 'datamoon_csv_local_writer';
CREATE ROLE datamoon_csv_reader LOGIN PASSWORD 'datamoon_csv_local_reader';

REVOKE ALL ON DATABASE datamoon_csv FROM PUBLIC;
GRANT CONNECT ON DATABASE datamoon_csv TO datamoon_csv_writer, datamoon_csv_reader;

CREATE SCHEMA uploads AUTHORIZATION datamoon_csv_writer;
GRANT USAGE ON SCHEMA uploads TO datamoon_csv_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE datamoon_csv_writer IN SCHEMA uploads
  GRANT SELECT ON TABLES TO datamoon_csv_reader;
