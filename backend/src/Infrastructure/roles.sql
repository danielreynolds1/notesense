-- The application owner installs the schema. CNPG manages all logins and
-- grants ns_restore membership of ns_setup with inheritance disabled.
REVOKE ALL ON DATABASE notesense FROM PUBLIC;
GRANT CONNECT ON DATABASE notesense TO ns_api,ns_check,ns_restore,ns_monitor;
GRANT TEMP ON DATABASE notesense TO ns_api;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public,login TO ns_api,ns_check;
GRANT USAGE ON SCHEMA public TO ns_monitor;
GRANT SELECT ON repository,history TO ns_monitor;
GRANT SELECT (position) ON outbox TO ns_monitor;

GRANT SELECT ON repository,history,analyses,grants,people,pages,reports,resources,
    layers,items,personal,events,fragments TO ns_api,ns_check;
GRANT SELECT (verified) ON recovery TO ns_api;
GRANT SELECT (verified,seal,position,tip) ON recovery TO ns_check;
GRANT SELECT (position) ON outbox TO ns_check;
GRANT SELECT,INSERT ON login.keys TO ns_api,ns_check;
GRANT SELECT,INSERT,DELETE ON login.attempts TO ns_api,ns_check;
GRANT SELECT,INSERT,UPDATE,DELETE ON login.sessions TO ns_api,ns_check;
GRANT SELECT,UPDATE ON login.throttle TO ns_api,ns_check;

GRANT UPDATE (position,tip,confirmed) ON repository TO ns_api;
GRANT SELECT ON receipts,audit,outbox TO ns_api;
GRANT INSERT ON history,receipts,audit,events,people,reports,resources TO ns_api;
GRANT USAGE ON SEQUENCE audit_id_seq,events_sequence_seq TO ns_api;
GRANT INSERT,DELETE ON outbox,grants TO ns_api;
GRANT INSERT,UPDATE ON analyses,pages,layers,personal TO ns_api;
GRANT INSERT,UPDATE,DELETE ON items,fragments TO ns_api;
