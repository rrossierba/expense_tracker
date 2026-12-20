"""Output of the application's own loggers (`src.*`).

Python's root logger has no handler by default, so without this the INFO
messages of the app (background jobs, security events) were silently dropped.
The handler is attached to the `src` logger only, with propagation off:
uvicorn and SQLAlchemy keep their own handlers and nothing is printed twice.
"""

import logging
import sys

APP_LOGGER = "src"
_HANDLER_NAME = "expense-tracker-app"


def configure_logging(level: int = logging.INFO) -> None:
    """Send the `src.*` loggers to stderr at `level`.

    Safe to call more than once: the handler is added only the first time.
    """
    logger = logging.getLogger(APP_LOGGER)
    logger.setLevel(level)
    logger.propagate = False
    if any(handler.get_name() == _HANDLER_NAME for handler in logger.handlers):
        return  # already configured (module imported twice, reload)
    handler = logging.StreamHandler(sys.stderr)
    handler.set_name(_HANDLER_NAME)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    logger.addHandler(handler)
