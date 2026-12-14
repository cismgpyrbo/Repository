CREATE TRIGGER IF NOT EXISTS trg_blog_audit_no_update
BEFORE UPDATE ON blog_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'blog_audit_logs are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_blog_audit_no_delete
BEFORE DELETE ON blog_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'blog_audit_logs are immutable');
END;
