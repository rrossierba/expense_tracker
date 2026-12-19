import os

# SECRET_KEY is required by Settings and has no default. Set a fixed test value
# before any `src` module is imported, so the suite does not depend on a local
# .env file (environment variables take precedence over .env).
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-only-0123456789abcdef"
