import type { Messages } from "./it";

/** Spanish texts. */
export const es: Messages = {
  intl: "es-ES",

  meta: {
    title: "Expense Tracker | Finanzas personales",
    description: "Registra ingresos, gastos y transferencias y planifica tus presupuestos personales",
  },

  common: {
    language: "Idioma",
    loadingData: "Cargando datos…",
    loading: "Cargando…",
    retry: "Reintentar",
    close: "Cerrar",
    cancel: "Cancelar",
    save: "Guardar",
    saving: "Guardando…",
    delete: "Eliminar",
    today: "Hoy",
    yesterday: "Ayer",
    zeroAmount: "0,00",
    name: "Nombre",
    color: "Color",
    type: "Tipo",
    amount: "Importe",
    currency: "Moneda",
    baseCurrency: "Moneda de referencia",
    account: "Cuenta",
    category: "Categoría",
    email: "Correo electrónico",
    password: "Contraseña",
    allExpenses: "Todos los gastos",
    uncategorized: "Sin categoría",
    unknownAccount: "Cuenta no disponible",
    newTransaction: "Nuevo movimiento",
    income: "Ingresos",
    spent: "Gastado",
    addRate: "Añade un tipo de cambio",
    discardTitle: "¿Cerrar sin guardar?",
    discardMessage: "Se perderán los datos introducidos.",
    discardConfirm: "Cerrar sin guardar",
    discardCancel: "Seguir editando",
  },

  nav: {
    label: "Secciones",
    menu: "Menú",
    dashboard: "Panel",
    transactions: "Movimientos",
    recurring: "Recurrentes",
    accounts: "Cuentas",
    categories: "Categorías y etiquetas",
    budgets: "Presupuestos y ahorro",
    analytics: "Análisis",
    settings: "Ajustes",
    user: "Usuario",
    currency: (code) => `Moneda: ${code}`,
    logout: "Cerrar sesión",
    logoutError: "No se ha podido cerrar la sesión: sigue abierta. Inténtalo de nuevo.",
  },

  auth: {
    welcome: "Te damos la bienvenida",
    loginIntro: "Introduce tus credenciales para acceder a tu Expense Tracker",
    emailPlaceholder: "nombre@ejemplo.com",
    showPassword: "Mostrar contraseña",
    hidePassword: "Ocultar contraseña",
    signingIn: "Iniciando sesión...",
    signIn: "Iniciar sesión",
    noAccount: "¿Todavía no tienes una cuenta?",
    registerLink: "Regístrate gratis",
    twoFactorTitle: "Verificación en dos pasos",
    recoveryIntro:
      "Introduce uno de los códigos de recuperación que guardaste. Cada código sirve una sola vez.",
    codeIntro: "Introduce el código de 6 cifras generado por tu aplicación de autenticación.",
    recoveryCode: "Código de recuperación",
    code: "Código",
    verifying: "Verificando...",
    verify: "Verificar",
    useAppCode: "Usar el código de la aplicación",
    useRecoveryCode: "¿No tienes la aplicación? Usa un código de recuperación",
    backToLogin: "Volver al inicio de sesión",
    registerTitle: "Crea tu cuenta",
    registerIntro: "Empieza a gestionar tus finanzas personales de forma inteligente",
    passwordWithMin: (min) => `Contraseña (mín. ${min} caracteres)`,
    confirmPassword: "Confirma la contraseña",
    passwordTooShort: (min) => `La contraseña debe tener al menos ${min} caracteres`,
    passwordMismatch: "Las contraseñas no coinciden",
    registering: "Creando la cuenta...",
    register: "Registrarse",
    haveAccount: "¿Ya tienes una cuenta?",
    loginLink: "Inicia sesión aquí",
  },

  accountTypes: {
    CHECKING: "Cuenta corriente",
    SAVINGS: "Ahorro",
    CREDIT_CARD: "Tarjeta de crédito",
    CASH: "Efectivo",
    INVESTMENT: "Inversiones",
  },

  transactionTypes: {
    EXPENSE: "Gasto",
    INCOME: "Ingreso",
    TRANSFER: "Transferencia",
  },

  accounts: {
    title: "Cuentas",
    description: "Reúne cuentas, tarjetas y efectivo en una única vista actualizada.",
    newAccount: "Nueva cuenta",
    total: "Saldo total",
    totalError: "No se ha podido cargar el total.",
    totalHint: "Suma de los saldos de las cuentas activas",
    missingRates: (currencies) =>
      `Falta el tipo de cambio para ${currencies}: estos saldos no están incluidos.`,
    emptyTitle: "No hay ninguna cuenta",
    emptyDescription:
      "Crea la primera cuenta para empezar a registrar movimientos y seguir tu patrimonio.",
    archive: "Archivar cuenta",
    archiveNamed: (name) => `Archivar ${name}`,
    archiveTitle: "¿Archivar la cuenta?",
    archiveMessage: (name) =>
      `“${name}” saldrá de la lista y del saldo total; sus movimientos se conservan. No se puede restaurar desde la aplicación. Los movimientos recurrentes vinculados siguen activos: si ya no los necesitas, ponlos en pausa.`,
    initialBalance: "Saldo inicial",
    addTitle: "Añadir una cuenta",
    addDescription:
      "Introduce el saldo real de partida: los movimientos posteriores lo actualizarán automáticamente.",
    name: "Nombre de la cuenta",
    namePlaceholder: "Ej. Cuenta principal",
    type: "Tipo",
    savingsAccount: "Cuenta de ahorro",
    create: "Crear cuenta",
  },

  account: {
    all: "Todas las cuentas",
    notFoundTitle: "Cuenta no encontrada",
    notFoundDescription: "La cuenta no existe o no es tuya.",
    archived: (type) => `${type}, archivada`,
    balance: "Saldo",
    currentBalance: "Saldo actual",
    import: "Importar de Excel",
    export: "Exportar a Excel",
    exporting: "Exportando…",
    exportFile: "movimientos",
    exportFileAccount: "cuenta",
    emptyTitle: "No hay movimientos en esta cuenta",
    emptyDescription: "Aquí aparecerán los ingresos, los gastos y las transferencias de la cuenta.",
  },

  transactions: {
    title: "Movimientos",
    showMore: "Mostrar más movimientos",
    unnamed: "Movimiento sin nombre",
    transferTo: (account) => `A ${account}`,
    transferFrom: (account) => `De ${account}`,
    deleteTitle: "¿Eliminar el movimiento?",
    deleteMessage: (title, date, amount) =>
      `“${title}” del ${date}, ${amount}, se eliminará definitivamente y se recalcularán los saldos.`,
    deleteConfirm: "Eliminar movimiento",
    allMonths: "Resultados en todos los meses",
    missingRates: (currencies) =>
      `Los totales no incluyen los importes en ${currencies}: falta el tipo de cambio.`,
    search: "Buscar en todos los meses",
    filters: (active) => (active ? `Filtros (${active})` : "Filtros"),
    allTypes: "Todos los tipos",
    expenses: "Gastos",
    transfers: "Transferencias",
    allAccounts: "Todas las cuentas",
    allCategories: "Todas las categorías",
    firstShown: (count) => `Se muestran los primeros ${count} movimientos.`,
    found: (count) =>
      count === 1 ? "1 movimiento encontrado." : `${count} movimientos encontrados.`,
    clear: "Borrar",
    notFoundTitle: "No se ha encontrado ningún movimiento",
    notFoundDescription: "Prueba con otro texto o borra los filtros.",
    emptyTitle: "No hay movimientos en este mes",
    emptyDescription: "Registra un ingreso, un gasto o una transferencia, o elige otro mes.",
    months: "Meses, con los gastos de cada uno",
    spentAmount: (amount) => `${amount} gastados`,
  },

  transactionForm: {
    editTitle: "Editar movimiento",
    noAccounts: "Antes de registrar un movimiento debes crear al menos una cuenta.",
    destination: "Cuenta de destino",
    selectAccount: "Selecciona la cuenta",
    exchangeRate: (from, to) => `Tipo de cambio (1 ${from} = ? ${to})`,
    suggestedRate: (source, date) => `Tipo propuesto: ${source}, ${date}`,
    received: (amount) => `La cuenta de destino recibirá ${amount}`,
    dateTime: "Fecha y hora",
    payer: "Procedencia",
    payee: "Comercio",
    payerPlaceholder: "Ej. Empresa",
    payeePlaceholder: "Ej. Supermercado",
    note: "Nota",
    optionalDetail: "Detalle opcional",
  },

  import: {
    title: "Importar de Excel",
    description: (account) => `Los movimientos se añadirán a la cuenta “${account}”.`,
    file: "Archivo Excel (.xlsx)",
    fileHint:
      "Usa un archivo exportado por la aplicación o la plantilla. Antes de guardar verás una vista previa.",
    fileTooBig: "El archivo supera los 2 MB.",
    template: "Descargar la plantilla vacía",
    templateFile: "plantilla-movimientos",
    reading: "Leyendo el archivo…",
    ignoredColumns: (columns) => `Columnas ignoradas: ${columns}`,
    errors: "Por corregir",
    errorsHint: "Estas filas no se importarán.",
    row: (number) => `Fila ${number}`,
    duplicates: "Posibles duplicados",
    duplicatesHint:
      "Excluidos, porque en la cuenta ya hay un movimiento igual. Selecciona los que quieras importar de todos modos.",
    fresh: "Movimientos nuevos",
    moreRows: "Mostrar más filas",
    submit: (count) =>
      count === 0 ? "Importar" : `Importar ${count} ${count === 1 ? "movimiento" : "movimientos"}`,
    submitting: "Importando…",
    doneTitle: "Importación completada",
    done: (count) =>
      count === 1
        ? "1 movimiento añadido a la cuenta."
        : `${count} movimientos añadidos a la cuenta.`,
  },

  dashboard: {
    monthError: "No se han podido cargar los datos del mes.",
    dueRecurring: (count) =>
      count === 1
        ? "Tienes 1 movimiento recurrente por confirmar."
        : `Tienes ${count} movimientos recurrentes por confirmar.`,
    toRecurring: "Ir a los recurrentes",
    missingRates: (currencies, base) =>
      `Falta el tipo de cambio para ${currencies}: estos importes no están incluidos en los totales en ${base}.`,
    addRate: "Añade un tipo de cambio en los ajustes",
    accounts: "Cuentas",
    netWorth: "Patrimonio",
    accountsError: "No se han podido cargar las cuentas.",
    upcoming: "Previsto",
    monthEnd: "Queda a fin de mes",
    noAccountsTitle: "No hay cuentas",
    noAccountsDescription:
      "Añade la cuenta o el efectivo que más usas: los movimientos parten de ahí.",
    firstAccount: "Crear la primera cuenta",
    about: (amount) => `unos ${amount}`,
    recent: "Movimientos recientes",
    allTransactions: "Todos los movimientos",
    recentError: "No se han podido cargar los movimientos.",
    noTransactionsTitle: "No hay movimientos",
    noTransactionsDescription:
      "Registra un gasto o un ingreso: aparecerá aquí y en la franja del mes.",
    transferFrom: (account) => `Transferencia de ${account}`,
    topCategories: "En qué se ha ido",
    details: "Detalles",
    categoriesError: "No se han podido cargar las categorías.",
    noExpenses: "Ningún gasto este mes.",
  },

  strip: {
    label: "El mes día a día",
    days: "Días, se recorren con las flechas",
    spent: (amount) => `${amount} gastados`,
    received: (amount) => `${amount} ingresados`,
    waitingSince: (day) => `pendiente desde el ${day}`,
    upcoming: "previsto",
    nothingPlanned: "nada previsto",
    noExpenses: "ningún gasto",
    today: "hoy",
    showTable: "Mostrar como tabla",
    upcomingIncome: "Ingreso previsto",
    expenses: "Gastos",
    empty: "Ningún movimiento este mes.",
    day: "Día",
    transaction: "Movimiento",
  },

  analytics: {
    title: "Análisis",
    description:
      "Consulta la relación entre ingresos, gastos y ahorro para tomar decisiones mejor informadas.",
    loading: "Preparando los análisis…",
    monthIncome: "Ingresos del mes",
    monthExpenses: "Gastos del mes",
    savingsRate: "Tasa de ahorro",
    trend: "Evolución de los últimos 12 meses",
    noDataTitle: "Datos insuficientes",
    noDataDescription: "El historial aparecerá cuando registres los primeros movimientos.",
    expenses: "Gastos",
    noExpensesTitle: "Ningún gasto",
    noExpensesDescription: "Registra algún gasto para ver la distribución.",
    byCategory: "Detalle por categoría",
    byCategoryHint: "Categorías ordenadas por su peso en el gasto del mes.",
    month: "Mes",
    saved: "Ahorro",
    months: "Meses, se recorren con las flechas",
    monthSummary: (month: string, income: string, expenses: string, saved: string) =>
      `${month}: ingresos ${income}, gastos ${expenses}, ahorro ${saved}`,
  },

  budgets: {
    title: "Presupuestos y ahorro",
    budgets: "Presupuestos",
    newBudget: "Nuevo presupuesto",
    editBudget: "Editar presupuesto",
    emptyTitle: "No hay presupuestos",
    emptyDescription: "Fija un límite mensual o anual, para todos los gastos o para una categoría.",
    deleteTitle: "¿Eliminar el presupuesto?",
    deleteMessage: (name) =>
      `El presupuesto “${name}” se eliminará definitivamente. Los movimientos no cambian.`,
    deleteConfirm: "Eliminar presupuesto",
    year: (year) => `Año ${year}`,
    today: (day) => `hoy, ${day}`,
    overLimit: "por encima del límite",
    overThreshold: (percentage) => `por encima del aviso (${percentage}%)`,
    left: "quedan por gastar",
    amountOf: (amount, total) => `${amount} de ${total}`,
    leftPerDay: (amount) => `Quedan ${amount} al día`,
    otherCategoryHint: "Para otra categoría, crea un nuevo presupuesto.",
    categoryHint: "Incluye las subcategorías.",
    limit: "Límite",
    period: "Periodo",
    monthly: "Mensual",
    yearly: "Anual",
    threshold: "Umbral de aviso (%)",
    thresholdHint: "A partir de aquí la barra cambia de color.",
  },

  goals: {
    title: "Objetivos de ahorro",
    newGoal: "Nuevo objetivo",
    editGoal: "Editar objetivo",
    emptyTitle: "No hay objetivos",
    emptyDescription: "Crea una meta para un viaje, una compra o el fondo de emergencia.",
    deleteTitle: "¿Eliminar el objetivo?",
    deleteMessage: (name, saved) =>
      `“${name}” se eliminará definitivamente, junto con el ahorro registrado de ${saved}.`,
    deleteConfirm: "Eliminar objetivo",
    reached: "Alcanzado",
    left: "por ahorrar",
    deposit: "Añadir",
    withdraw: "Retirar",
    depositTo: (name) => `Añadir a ${name}`,
    withdrawFrom: (name) => `Retirar de ${name}`,
    nameRequired: "Escribe un nombre",
    namePlaceholder: "Ej. Fondo de emergencia",
    target: "Importe que quieres alcanzar",
    newTotal: (amount) => `Nuevo total: ${amount}`,
    currentTotal: (amount) => `Ahora hay ${amount}`,
    balanceHint:
      "El saldo de las cuentas no cambia: para mover dinero, registra una transferencia.",
  },

  categories: {
    title: "Categorías y etiquetas",
    description:
      "Organiza los movimientos para obtener análisis más claros y búsquedas inmediatas.",
    categories: "Categorías",
    categoriesHint: "Clasifica ingresos y gastos.",
    addCategory: "Categoría",
    emptyTitle: "No hay categorías",
    emptyDescription: "Crea categorías personales para organizar los movimientos.",
    system: "predefinida",
    personal: "personal",
    archive: "Archivar",
    archiveNamed: (name) => `Archivar ${name}`,
    archiveTitle: "¿Archivar la categoría?",
    archiveMessage: (name) =>
      `“${name}” ya no se podrá seleccionar y sus movimientos aparecerán sin categoría en la lista. No se puede restaurar desde la aplicación.`,
    archiveConfirm: "Archivar categoría",
    newCategory: "Nueva categoría",
    namePlaceholder: "Ej. Casa",
    create: "Crear categoría",
    tags: "Etiquetas personales",
    tagsHint: "Etiquetas transversales y flexibles.",
    addTag: "Etiqueta",
    noTagsTitle: "No hay etiquetas",
    noTagsDescription: "Añade una etiqueta como Viaje, Trabajo o Familia.",
    deleteTagNamed: (name) => `Eliminar la etiqueta ${name}`,
    deleteTagTitle: "¿Eliminar la etiqueta?",
    deleteTagMessage: (name) =>
      `“${name}” se eliminará definitivamente y se quitará de todos los movimientos que la usan.`,
    deleteTagConfirm: "Eliminar etiqueta",
    newTag: "Nueva etiqueta",
    tagPlaceholder: "Ej. Viaje",
    createTag: "Crear etiqueta",
  },

  recurring: {
    title: "Movimientos recurrentes",
    description:
      "Nómina, alquiler, suscripciones: al vencer, el movimiento se crea automáticamente o espera tu confirmación.",
    newItem: "Nuevo recurrente",
    expense: "Gasto",
    frequencies: {
      DAILY: "Cada día",
      WEEKLY: "Cada semana",
      MONTHLY: "Cada mes",
      YEARLY: "Cada año",
    },
    emptyTitle: "No hay movimientos recurrentes",
    emptyDescription:
      "Añade los ingresos y los gastos que se repiten, como la nómina, el alquiler o las suscripciones.",
    transaction: "Movimiento",
    frequency: "Frecuencia",
    nextDate: "Próxima fecha",
    mode: "Modo",
    finished: "Finalizado",
    paused: "En pausa",
    toConfirm: "Por confirmar",
    automatic: "Automático",
    withConfirmation: "Con confirmación",
    confirm: "Confirmar y registrar el movimiento",
    skip: "Omitir este vencimiento",
    pause: "Poner en pausa",
    resume: "Reactivar",
    edit: "Editar recurrente",
    backlogTitle: "¿Registrar también los atrasados?",
    backlogMessage: (count) =>
      count === 1
        ? "La fecha de inicio ya ha pasado: en menos de una hora se registrará 1 movimiento."
        : `La fecha de inicio ya ha pasado: en menos de una hora empezarán a registrarse ${count} movimientos.`,
    save: "Guardar recurrente",
    resumeTitle: "¿Reactivar el movimiento recurrente?",
    resumeMessage: (name, date, count) =>
      `“${name}” tiene vencimientos atrasados desde el ${date}: ${
        count === 1
          ? "en menos de una hora se registrará 1 movimiento."
          : `en menos de una hora empezarán a registrarse ${count} movimientos.`
      }`,
    skipTitle: "¿Omitir el vencimiento?",
    skipMessage: (name, date) =>
      `“${name}” del ${date} no se registrará y se pasará al siguiente vencimiento. No se puede deshacer desde la aplicación.`,
    skipConfirm: "Omitir vencimiento",
    deleteTitle: "¿Eliminar el movimiento recurrente?",
    deleteMessage: (name) =>
      `“${name}” se eliminará definitivamente y no creará más movimientos. Los ya registrados se conservan.`,
    deleteConfirm: "Eliminar recurrente",
    formTitle: "Nuevo movimiento recurrente",
    formDescription:
      "El primer movimiento cae en la fecha de inicio y luego se repite con la frecuencia elegida.",
    editTitle: "Editar movimiento recurrente",
    editDescription:
      "Los cambios se aplican a partir del próximo vencimiento. Los movimientos ya registrados no cambian.",
    from: "Desde",
    until: "Hasta (opcional)",
    payeePlaceholder: "Ej. Alquiler",
    note: "Descripción",
    autoCreate: "Registrar automáticamente al vencer",
    autoCreateHint:
      "Si no está seleccionado, el movimiento queda en esta página para confirmarlo u omitirlo.",
  },

  settings: {
    title: "Ajustes",
    description:
      "Moneda de referencia, zona horaria, seguridad del acceso y tipos de cambio usados para los totales.",
    preferences: "Preferencias",
    preferencesHint:
      "Los totales, los presupuestos y los gráficos se expresan en la moneda de referencia. Los meses y los años empiezan a la medianoche de tu zona horaria.",
    timeZone: "Zona horaria",
    savePreferences: "Guardar preferencias",
    currencyTitle: (code: string) => `¿Cambiar a ${code}?`,
    currencyMessage: (from: string, to: string) =>
      `Los importes de presupuestos y objetivos se convertirán de ${from} a ${to} al cambio de hoy. Si vuelves atrás, podrían variar ligeramente.`,
    currencyConfirm: "Cambiar moneda",
    saved: "Guardadas",
    theme: "Apariencia",
    themeHint:
      "Se aplica a este navegador. «Dispositivo» sigue el tema del teléfono o del ordenador.",
    themeSystem: "Dispositivo",
    themeLight: "Claro",
    themeDark: "Oscuro",
    currentRates: "Tipos de cambio en uso hoy",
    currentRatesHint:
      "Para cada moneda de tus cuentas: los tipos manuales tienen prioridad sobre los de referencia del Banco Central Europeo, actualizados cada día laborable.",
    loadingRates: "Cargando tipos de cambio",
    noRatesNeeded: "Todas tus cuentas ya están en la moneda de referencia.",
    rate: "Tipo de cambio",
    date: "Fecha",
    source: "Fuente",
    manual: "Manual",
    ecb: "BCE",
    noRate: "Sin tipo de cambio: añade uno",
    manualRates: "Tipos de cambio manuales",
    manualRatesHint:
      "Útiles para monedas sin tipo del BCE o para usar el cambio real de tu banco. Un tipo se aplica desde su fecha hasta que añadas uno más reciente.",
    rateFrom: "De (1 unidad)",
    rateTo: "A",
    validFrom: "Válido desde",
    addRate: "Añadir tipo de cambio",
    loadingManualRates: "Cargando tipos de cambio manuales",
    noManualTitle: "No hay tipos de cambio manuales",
    noManualDescription: "Se usan los tipos del BCE.",
    since: (date) => `desde el ${date}`,
    replaceTitle: "¿Sustituir el tipo de cambio?",
    replaceMessage: (date, current, next) =>
      `Desde el ${date} ya existe el tipo ${current}. Se sustituirá por ${next}.`,
    replaceConfirm: "Sustituir tipo de cambio",
    deleteTitle: "¿Eliminar el tipo de cambio?",
    deleteMessage: (rate, date) =>
      `El tipo ${rate} desde el ${date} se eliminará definitivamente. Los totales, los presupuestos y los gráficos podrían cambiar.`,
    deleteConfirm: "Eliminar tipo de cambio",
  },

  password: {
    hintWithCode:
      "Para cambiarla necesitas la contraseña actual y un código de la verificación en dos pasos.",
    hint: "Para cambiarla necesitas la contraseña actual. Si activas la verificación en dos pasos, también necesitarás un código.",
    change: "Cambiar contraseña",
    changed: "Contraseña cambiada. Se han cerrado las demás sesiones.",
    description: (min) =>
      `Al menos ${min} caracteres; no se aceptan las contraseñas más comunes. Tras el cambio, se cierran las demás sesiones abiertas.`,
    current: "Contraseña actual",
    new: "Nueva contraseña",
    repeat: "Repite la nueva contraseña",
    mismatch: "Las dos contraseñas nuevas no coinciden.",
  },

  twoFactor: {
    title: "Verificación en dos pasos",
    description:
      "Al iniciar sesión, además de la contraseña, se pide un código generado por una aplicación de autenticación (Google Authenticator, 1Password, Authy y similares).",
    enabled: "Activada",
    disabled: "No activada",
    codesLeft: (count) => `Códigos de recuperación sin usar: ${count}.`,
    codesLow: "Genera otros nuevos antes de quedarte sin ellos.",
    newCodes: "Nuevos códigos de recuperación",
    disable: "Desactivar",
    start: "Activar la verificación en dos pasos",
    confirmPassword: "Confirma la contraseña",
    continue: "Continuar",
    qrCode: "Código QR para escanear con la aplicación de autenticación",
    stepOpen: "Abre la aplicación de autenticación y añade una cuenta nueva.",
    stepScan: "Escanea el código QR o introduce a mano la clave de abajo.",
    stepCode: "Escribe el código de 6 cifras que muestra la aplicación.",
    appCode: "Código de la aplicación",
    enable: "Activar",
    disableHint:
      "Si la desactivas, el inicio de sesión solo pedirá la contraseña y se cerrarán las demás sesiones abiertas.",
    regenerateHint: "Los códigos de recuperación actuales dejarán de funcionar.",
    anyCode: "Código de la aplicación o de recuperación",
    regenerate: "Generar códigos nuevos",
    saveCodes:
      "Guarda estos códigos en un lugar seguro, por ejemplo un gestor de contraseñas. Los necesitarás si pierdes el teléfono: cada uno sirve una sola vez y no se volverán a mostrar.",
    copy: "Copiar",
    copied: "Copiados",
    download: "Descargar",
    codesSaved: "He guardado los códigos",
  },

  errors: {
    generic: "No se ha podido completar la operación. Inténtalo de nuevo.",
    network: "El servidor no responde: comprueba la conexión e inténtalo de nuevo.",
    invalidData: "Algunos datos no son válidos: compruébalos e inténtalo de nuevo.",
    tooManyAttempts: "Demasiados intentos: vuelve a probar más tarde.",
    retryInMinutes: (minutes) =>
      `Demasiados intentos: vuelve a probar en ${minutes === 1 ? "un minuto" : `${minutes} minutos`}.`,
    retryInHours: (hours) =>
      `Demasiados intentos: vuelve a probar en aproximadamente ${hours === 1 ? "una hora" : `${hours} horas`}.`,
  },

  apiErrors: {
    "An unexpected error occurred": "No se ha podido completar la operación. Inténtalo de nuevo.",
    "An account with this email already exists": "Ya existe una cuenta con este correo electrónico.",
    "This password is too common, choose another one":
      "Esta contraseña es de las más usadas y fáciles de adivinar: elige otra.",
    "The password cannot be the email address":
      "La contraseña no puede ser la dirección de correo electrónico.",
    "The new password must be different from the current one":
      "La nueva contraseña debe ser distinta de la actual.",
    "Authentication code required":
      "Introduce el código de la aplicación o un código de recuperación.",
    "Invalid email or password": "Correo electrónico o contraseña incorrectos.",
    "Account is currently inactive": "Esta cuenta no está activa.",
    "Account is inactive": "Esta cuenta no está activa.",
    "Incorrect password": "Contraseña incorrecta.",
    "Invalid authentication code": "Código no válido o ya usado.",
    "Login expired, sign in again":
      "El inicio de sesión ha caducado: introduce de nuevo el correo electrónico y la contraseña.",
    "Session expired, please login again": "La sesión ha caducado: inicia sesión de nuevo.",
    "Start the two-factor setup first": "Vuelve a iniciar la activación.",
    "Two-factor authentication is already enabled":
      "La verificación en dos pasos ya está activada.",
    "Two-factor authentication is not enabled": "La verificación en dos pasos no está activada.",
    "Two-factor authentication is not configured on this server":
      "La verificación en dos pasos no está disponible en este servidor.",
    "Two-factor authentication is temporarily unavailable":
      "La verificación en dos pasos no está disponible en este momento.",
    "Account not found": "La cuenta ya no existe.",
    "Category not found": "La categoría ya no existe.",
    "Tag not found": "La etiqueta ya no existe.",
    "Transaction not found": "El movimiento ya no existe.",
    "Recurring transaction not found": "El movimiento recurrente ya no existe.",
    "Budget not found": "El presupuesto ya no existe.",
    "Savings goal not found": "El objetivo ya no existe.",
    "Exchange rate not found": "El tipo de cambio ya no existe.",
    "Source and destination accounts must be different":
      "La cuenta de destino debe ser distinta de la de origen.",
    "Withdrawal amount exceeds current savings goal balance":
      "El importe supera lo que hay en el objetivo.",
    "The savings goal balance would be too large":
      "El total del objetivo sería demasiado grande.",
    "Recurring transaction is finished: no occurrences left before end_date":
      "El movimiento recurrente ha finalizado: no quedan vencimientos.",
    "next_execution_date cannot be after end_date":
      "La próxima fecha no puede ser posterior a la fecha de fin.",
    "Recurring transaction is not active": "El movimiento recurrente está en pausa.",
    "Recurring transaction is not due yet": "El movimiento recurrente aún no ha vencido.",
    "This occurrence has already been handled or moved":
      "Este vencimiento ya se ha gestionado o cambiado de fecha.",
    "No exchange rate to convert budgets and savings goals into the new currency":
      "Falta el tipo de cambio para convertir presupuestos y objetivos. Añade uno entre las dos monedas e inténtalo de nuevo.",
    "A budget or savings goal would be too large in the new currency":
      "Un presupuesto u objetivo sería demasiado grande en la nueva moneda.",
  },
};
