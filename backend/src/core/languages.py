"""Languages of the application.

The API answers in English and the frontend translates it; only the texts that
the backend writes for the user, such as the Excel files, follow the language.
"""

from typing import Literal

Language = Literal["it", "en", "es"]

DEFAULT_LANGUAGE: Language = "it"
