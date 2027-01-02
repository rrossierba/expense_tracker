"""Texts of the Excel files and of their import, in the languages of the app.

The user reads them in the file and in the preview of the import. The messages
are templates for `str.format`.
"""

from dataclasses import dataclass

from src.core.languages import Language

# Columns of the file; their names in each language are in `FileTexts.columns`
DATE = "date"
TYPE = "type"
AMOUNT = "amount"
CURRENCY = "currency"
PAYEE = "payee"
NOTE = "note"
CATEGORY = "category"
OTHER_ACCOUNT = "other_account"
RATE = "rate"

# Types of the rows; their names in each language are in `FileTexts.types`
EXPENSE = "expense"
INCOME = "income"
TRANSFER_OUT = "transfer_out"
TRANSFER_IN = "transfer_in"

# Names used by the files exported in the past, which can still be imported
EARLIER_TYPE_NAMES = {"Uscita": EXPENSE}


@dataclass(frozen=True)
class FileTexts:
    """All the texts in one language. `name` in a message is that of a column."""

    export_file: str
    template_file: str
    sheet: str
    choices_sheet: str
    columns: dict[str, str]
    types: dict[str, str]

    # The whole file
    file_over_size: str
    file_too_large: str
    not_excel: str
    no_rows: str
    too_many_rows: str
    repeated_column: str
    missing_columns: str

    # One cell
    missing: str
    invalid: str
    ambiguous: str
    not_positive: str
    too_big: str
    too_many_decimals: str
    too_long: str
    invalid_date: str
    date_out_of_range: str
    invalid_type: str
    transfers_only: str
    other_currency: str
    same_account: str
    unknown_account: str
    ambiguous_account: str
    same_currency: str
    unknown_category: str
    ambiguous_category: str


FILE_TEXTS: dict[Language, FileTexts] = {
    "it": FileTexts(
        export_file="movimenti.xlsx",
        template_file="modello-movimenti.xlsx",
        sheet="Movimenti",
        choices_sheet="Valori",
        columns={
            DATE: "Data",
            TYPE: "Tipo",
            AMOUNT: "Importo",
            CURRENCY: "Valuta",
            PAYEE: "Esercente",
            NOTE: "Nota",
            CATEGORY: "Categoria",
            OTHER_ACCOUNT: "Altro conto",
            RATE: "Cambio",
        },
        types={
            EXPENSE: "Spesa",
            INCOME: "Entrata",
            TRANSFER_OUT: "Trasferimento inviato",
            TRANSFER_IN: "Trasferimento ricevuto",
        },
        file_over_size="Il file supera i {size} MB.",
        file_too_large="Il file è troppo grande.",
        not_excel="Il file non è un Excel valido (.xlsx).",
        no_rows="Il file non contiene movimenti.",
        too_many_rows="Il file ha più di {max} movimenti: dividilo in più file.",
        repeated_column="La colonna “{name}” compare più di una volta.",
        missing_columns="Colonne mancanti: {names}. Usa il modello o un file esportato dall'app.",
        missing="{name} mancante",
        invalid="{name} non valido",
        ambiguous="{name} ambiguo: “{value}”. Usa una cella numerica",
        not_positive="{name} deve essere maggiore di zero: il segno dipende dal tipo",
        too_big="{name} troppo grande",
        too_many_decimals="{name} con più di {max} decimali",
        too_long="{name} più lungo di {max} caratteri",
        invalid_date="Data non valida: usa il formato gg/mm/aaaa",
        date_out_of_range="Data fuori dal periodo {first}-{last}",
        invalid_type="Tipo non valido: usa {types}",
        transfers_only="{name}: solo per i trasferimenti",
        other_currency="Valuta diversa da quella del conto “{account}” ({currency})",
        same_account="{name}: è lo stesso conto del file",
        unknown_account="{name}: “{account}” non esiste",
        ambiguous_account="{name}: più conti si chiamano “{account}”",
        same_currency="{name}: i due conti hanno la stessa valuta",
        unknown_category=(
            "Categoria “{category}”: non trovata, il movimento sarà senza categoria"
        ),
        ambiguous_category=(
            "Categoria “{category}”: più categorie con questo nome, "
            "il movimento sarà senza categoria"
        ),
    ),
    "en": FileTexts(
        export_file="transactions.xlsx",
        template_file="transactions-template.xlsx",
        sheet="Transactions",
        choices_sheet="Values",
        columns={
            DATE: "Date",
            TYPE: "Type",
            AMOUNT: "Amount",
            CURRENCY: "Currency",
            PAYEE: "Payee",
            NOTE: "Note",
            CATEGORY: "Category",
            OTHER_ACCOUNT: "Other account",
            RATE: "Exchange rate",
        },
        types={
            EXPENSE: "Expense",
            INCOME: "Income",
            TRANSFER_OUT: "Transfer sent",
            TRANSFER_IN: "Transfer received",
        },
        file_over_size="The file is larger than {size} MB.",
        file_too_large="The file is too large.",
        not_excel="The file is not a valid Excel file (.xlsx).",
        no_rows="The file has no transactions.",
        too_many_rows="The file has more than {max} transactions: split it into several files.",
        repeated_column="The column “{name}” appears more than once.",
        missing_columns="Missing columns: {names}. Use the template or a file exported by the app.",
        missing="{name} is missing",
        invalid="{name} is not valid",
        ambiguous="{name} is ambiguous: “{value}”. Use a numeric cell",
        not_positive="{name} must be greater than zero: the sign depends on the type",
        too_big="{name} is too large",
        too_many_decimals="{name} has more than {max} decimals",
        too_long="{name} is longer than {max} characters",
        invalid_date="Date is not valid: use the format dd/mm/yyyy",
        date_out_of_range="Date is outside the period {first}-{last}",
        invalid_type="Type is not valid: use {types}",
        transfers_only="{name}: only for transfers",
        other_currency="Currency differs from that of the account “{account}” ({currency})",
        same_account="{name}: it is the same account as the file",
        unknown_account="{name}: “{account}” does not exist",
        ambiguous_account="{name}: several accounts are called “{account}”",
        same_currency="{name}: the two accounts have the same currency",
        unknown_category=(
            "Category “{category}”: not found, the transaction will have no category"
        ),
        ambiguous_category=(
            "Category “{category}”: several categories have this name, "
            "the transaction will have no category"
        ),
    ),
    "es": FileTexts(
        export_file="movimientos.xlsx",
        template_file="plantilla-movimientos.xlsx",
        sheet="Movimientos",
        choices_sheet="Valores",
        columns={
            DATE: "Fecha",
            TYPE: "Tipo",
            AMOUNT: "Importe",
            CURRENCY: "Moneda",
            PAYEE: "Comercio",
            NOTE: "Nota",
            CATEGORY: "Categoría",
            OTHER_ACCOUNT: "Otra cuenta",
            RATE: "Tipo de cambio",
        },
        types={
            EXPENSE: "Gasto",
            INCOME: "Ingreso",
            TRANSFER_OUT: "Transferencia enviada",
            TRANSFER_IN: "Transferencia recibida",
        },
        file_over_size="El archivo supera los {size} MB.",
        file_too_large="El archivo es demasiado grande.",
        not_excel="El archivo no es un Excel válido (.xlsx).",
        no_rows="El archivo no contiene movimientos.",
        too_many_rows="El archivo tiene más de {max} movimientos: divídelo en varios archivos.",
        repeated_column="La columna “{name}” aparece más de una vez.",
        missing_columns=(
            "Faltan columnas: {names}. Usa la plantilla o un archivo exportado por la aplicación."
        ),
        missing="{name}: falta el valor",
        invalid="{name}: valor no válido",
        ambiguous="{name}: valor ambiguo, “{value}”. Usa una celda numérica",
        not_positive="{name}: debe ser mayor que cero, el signo depende del tipo",
        too_big="{name}: valor demasiado grande",
        too_many_decimals="{name}: tiene más de {max} decimales",
        too_long="{name}: tiene más de {max} caracteres",
        invalid_date="Fecha no válida: usa el formato dd/mm/aaaa",
        date_out_of_range="Fecha fuera del periodo {first}-{last}",
        invalid_type="Tipo no válido: usa {types}",
        transfers_only="{name}: solo para las transferencias",
        other_currency="Moneda distinta de la de la cuenta “{account}” ({currency})",
        same_account="{name}: es la misma cuenta del archivo",
        unknown_account="{name}: “{account}” no existe",
        ambiguous_account="{name}: varias cuentas se llaman “{account}”",
        same_currency="{name}: las dos cuentas tienen la misma moneda",
        unknown_category=(
            "Categoría “{category}”: no encontrada, el movimiento quedará sin categoría"
        ),
        ambiguous_category=(
            "Categoría “{category}”: hay varias con este nombre, "
            "el movimiento quedará sin categoría"
        ),
    ),
}


def file_texts(language: str) -> FileTexts:
    """The texts in the language of a user, whose column in the database is a `str`."""
    return next(texts for code, texts in FILE_TEXTS.items() if code == language)
