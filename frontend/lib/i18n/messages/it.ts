/**
 * Italian texts, and the model of the other languages: {@link Messages} is
 * their type, so a text missing from a translation is a type error.
 *
 * A text with a value in it is a function. `apiErrors` maps the exact messages
 * of the backend: change them together.
 */
export const it = {
  /** Locale of numbers and dates. */
  intl: "it-IT",

  meta: {
    title: "Expense Tracker | Gestione Finanziaria Personale",
    description: "Traccia entrate, spese, trasferimenti e pianifica i tuoi budget personali",
  },

  common: {
    language: "Lingua",
    loadingData: "Caricamento dati…",
    loading: "Caricamento…",
    retry: "Riprova",
    close: "Chiudi",
    cancel: "Annulla",
    save: "Salva",
    saving: "Salvataggio…",
    delete: "Elimina",
    today: "Oggi",
    yesterday: "Ieri",
    zeroAmount: "0,00",
    name: "Nome",
    color: "Colore",
    type: "Tipo",
    amount: "Importo",
    currency: "Valuta",
    baseCurrency: "Valuta di riferimento",
    account: "Conto",
    category: "Categoria",
    tags: "Tag",
    restore: "Ripristina",
    restoreNamed: (name: string) => `Ripristina ${name}`,
    email: "Email",
    password: "Password",
    allExpenses: "Tutte le spese",
    uncategorized: "Senza categoria",
    unknownAccount: "Conto non disponibile",
    newTransaction: "Nuovo movimento",
    income: "Entrate",
    spent: "Speso",
    addRate: "Aggiungi un tasso",
    discardTitle: "Chiudere senza salvare?",
    discardMessage: "I dati inseriti andranno persi.",
    discardConfirm: "Chiudi senza salvare",
    discardCancel: "Continua a modificare",
  },

  nav: {
    skipToContent: "Vai al contenuto",
    label: "Sezioni",
    menu: "Menu",
    dashboard: "Dashboard",
    transactions: "Movimenti",
    recurring: "Ricorrenti",
    accounts: "Conti",
    categories: "Categorie e tag",
    budgets: "Budget e risparmio",
    analytics: "Analisi",
    settings: "Impostazioni",
    user: "Utente",
    currency: (code: string) => `Valuta: ${code}`,
    logout: "Esci",
    logoutError: "Non è stato possibile uscire: la sessione è ancora aperta. Riprova.",
  },

  errorPages: {
    notFoundTitle: "Pagina non trovata",
    notFoundDescription: "L'indirizzo non è corretto, o la pagina non esiste più.",
    backToDashboard: "Vai alla Dashboard",
    errorTitle: "Qualcosa non ha funzionato",
    errorDescription: "La pagina non si è caricata. Riprova tra poco.",
  },

  auth: {
    welcome: "Bentornato",
    loginIntro: "Inserisci le tue credenziali per accedere al tuo Expense Tracker",
    emailPlaceholder: "nome@esempio.com",
    showPassword: "Mostra password",
    hidePassword: "Nascondi password",
    signingIn: "Accesso in corso...",
    signIn: "Accedi",
    noAccount: "Non hai ancora un account?",
    registerLink: "Registrati gratuitamente",
    twoFactorTitle: "Verifica in due passaggi",
    recoveryIntro:
      "Inserisci uno dei codici di recupero che hai salvato. Ogni codice vale una sola volta.",
    codeIntro: "Inserisci il codice a 6 cifre generato dalla tua app di autenticazione.",
    recoveryCode: "Codice di recupero",
    code: "Codice",
    verifying: "Verifica in corso...",
    verify: "Verifica",
    useAppCode: "Usa il codice dell'app",
    useRecoveryCode: "Non hai l'app? Usa un codice di recupero",
    backToLogin: "Torna all'accesso",
    registerTitle: "Crea il tuo Account",
    registerIntro: "Inizia a gestire le tue finanze personali in modo intelligente",
    passwordWithMin: (min: number) => `Password (min. ${min} caratteri)`,
    confirmPassword: "Conferma Password",
    passwordTooShort: (min: number) => `La password deve contenere almeno ${min} caratteri`,
    passwordMismatch: "Le password non coincidono",
    registering: "Creazione account...",
    register: "Registrati",
    haveAccount: "Hai già un account?",
    loginLink: "Accedi qui",
  },

  accountTypes: {
    CHECKING: "Conto corrente",
    SAVINGS: "Risparmio",
    CREDIT_CARD: "Carta di credito",
    CASH: "Contanti",
    INVESTMENT: "Investimenti",
  },

  transactionTypes: {
    EXPENSE: "Uscita",
    INCOME: "Entrata",
    TRANSFER: "Trasferimento",
  },

  accounts: {
    title: "Conti finanziari",
    description: "Riunisci conti, carte e liquidità in un'unica vista aggiornata.",
    newAccount: "Nuovo conto",
    total: "Saldo complessivo",
    totalError: "Il totale non è stato caricato.",
    totalHint: "Somma dei saldi dei conti attivi",
    missingRates: (currencies: string) =>
      `Manca il tasso di cambio per ${currencies}: questi saldi non sono inclusi.`,
    emptyTitle: "Nessun conto configurato",
    emptyDescription:
      "Crea il primo conto per iniziare a registrare movimenti e monitorare il patrimonio.",
    edit: "Modifica conto",
    editNamed: (name: string) => `Modifica ${name}`,
    editTitle: "Modifica il conto",
    editDescription:
      "La valuta e il saldo iniziale non si possono cambiare: ne dipendono i movimenti già registrati.",
    archivedTitle: "Conti archiviati",
    archivedHint: "Non contano nel saldo complessivo. I loro movimenti restano negli elenchi.",
    archive: "Archivia conto",
    archiveNamed: (name: string) => `Archivia ${name}`,
    archiveTitle: "Archiviare il conto?",
    archiveMessage: (name: string) =>
      `“${name}” uscirà dall'elenco e dal saldo complessivo; i suoi movimenti restano. Potrai ripristinarlo dall'elenco dei conti archiviati. Eventuali ricorrenze collegate restano attive: se non servono più, mettile in pausa.`,
    initialBalance: "Saldo iniziale",
    addTitle: "Aggiungi un conto",
    addDescription:
      "Inserisci il saldo reale di partenza: i movimenti successivi lo aggiorneranno automaticamente.",
    name: "Nome del conto",
    namePlaceholder: "Es. Conto principale",
    type: "Tipologia",
    savingsAccount: "Conto risparmio",
    create: "Crea conto",
  },

  account: {
    all: "Tutti i conti",
    notFoundTitle: "Conto non trovato",
    notFoundDescription: "Il conto non esiste o non è tra i tuoi.",
    archived: (type: string) => `${type}, archiviato`,
    balance: "Saldo",
    currentBalance: "Saldo attuale",
    import: "Importa da Excel",
    export: "Esporta in Excel",
    exporting: "Esportazione…",
    exportFile: "movimenti",
    exportFileAccount: "conto",
    emptyTitle: "Nessun movimento su questo conto",
    emptyDescription: "Qui compariranno le entrate, le spese e i trasferimenti del conto.",
  },

  transactions: {
    title: "Movimenti",
    showMore: "Mostra altri movimenti",
    unnamed: "Movimento senza nome",
    transferTo: (account: string) => `Verso ${account}`,
    transferFrom: (account: string) => `Da ${account}`,
    deleteTitle: "Eliminare il movimento?",
    deleteMessage: (title: string, date: string, amount: string) =>
      `“${title}” del ${date}, ${amount}, verrà eliminato definitivamente e i saldi saranno ricalcolati.`,
    deleteConfirm: "Elimina movimento",
    allMonths: "Risultati in tutti i mesi",
    missingRates: (currencies: string) =>
      `I totali non comprendono gli importi in ${currencies}: manca il tasso di cambio.`,
    search: "Cerca in tutti i mesi",
    filters: (active: number) => (active ? `Filtri (${active})` : "Filtri"),
    allTypes: "Tutti i tipi",
    expenses: "Uscite",
    transfers: "Trasferimenti",
    allAccounts: "Tutti i conti",
    allCategories: "Tutte le categorie",
    firstShown: (count: number) => `Mostrati i primi ${count} movimenti.`,
    found: (count: number) =>
      count === 1 ? "1 movimento trovato." : `${count} movimenti trovati.`,
    clear: "Azzera",
    notFoundTitle: "Nessun movimento trovato",
    notFoundDescription: "Prova con un altro testo o azzera i filtri.",
    emptyTitle: "Nessun movimento in questo mese",
    emptyDescription:
      "Registra un'entrata, una spesa o un trasferimento, oppure scegli un altro mese.",
    previousMonth: "Mese precedente",
    nextMonth: "Mese successivo",
    year: "Anno",
    months: "Mesi, con le spese di ognuno",
    spentAmount: (amount: string) => `${amount} spesi`,
  },

  transactionForm: {
    editTitle: "Modifica movimento",
    noAccounts: "Prima di registrare un movimento devi creare almeno un conto.",
    destination: "Conto di destinazione",
    selectAccount: "Seleziona il conto",
    exchangeRate: (from: string, to: string) => `Tasso di cambio (1 ${from} = ? ${to})`,
    suggestedRate: (source: string, date: string) => `Tasso proposto: ${source}, ${date}`,
    received: (amount: string) => `Il conto di destinazione riceverà ${amount}`,
    dateTime: "Data e ora",
    payer: "Provenienza",
    payee: "Esercente",
    payerPlaceholder: "Es. Datore di lavoro",
    payeePlaceholder: "Es. Supermercato",
    note: "Nota",
    optionalDetail: "Dettaglio facoltativo",
  },

  import: {
    title: "Importa da Excel",
    description: (account: string) => `I movimenti verranno aggiunti al conto “${account}”.`,
    file: "File Excel (.xlsx)",
    fileHint:
      "Usa un file esportato dall’app oppure il modello. Prima di salvare vedrai un’anteprima.",
    fileTooBig: "Il file supera i 2 MB.",
    template: "Scarica il modello vuoto",
    templateFile: "modello-movimenti",
    reading: "Lettura del file…",
    ignoredColumns: (columns: string) => `Colonne ignorate: ${columns}`,
    errors: "Da correggere",
    errorsHint: "Queste righe non verranno importate.",
    row: (number: number) => `Riga ${number}`,
    duplicates: "Probabili duplicati",
    duplicatesHint:
      "Esclusi, perché nel conto c’è già un movimento uguale. Seleziona quelli da importare comunque.",
    fresh: "Nuovi movimenti",
    moreRows: "Mostra altre righe",
    submit: (count: number) =>
      count === 0 ? "Importa" : `Importa ${count} ${count === 1 ? "movimento" : "movimenti"}`,
    submitting: "Importazione…",
    doneTitle: "Importazione completata",
    done: (count: number) =>
      count === 1
        ? "1 movimento aggiunto al conto."
        : `${count} movimenti aggiunti al conto.`,
  },

  dashboard: {
    monthError: "I dati del mese non sono stati caricati.",
    dueRecurring: (count: number) =>
      count === 1
        ? "Hai 1 movimento ricorrente da confermare."
        : `Hai ${count} movimenti ricorrenti da confermare.`,
    toRecurring: "Vai ai ricorrenti",
    missingRates: (currencies: string, base: string) =>
      `Manca il tasso di cambio per ${currencies}: questi importi non sono inclusi nei totali in ${base}.`,
    addRate: "Aggiungi un tasso nelle impostazioni",
    accounts: "Conti",
    netWorth: "Patrimonio",
    accountsError: "I conti non sono stati caricati.",
    upcoming: "In arrivo",
    monthEnd: "Resta a fine mese",
    noAccountsTitle: "Nessun conto",
    noAccountsDescription:
      "Aggiungi il conto o il contante che usi di più: i movimenti partono da lì.",
    firstAccount: "Crea il primo conto",
    about: (amount: string) => `circa ${amount}`,
    recent: "Movimenti recenti",
    allTransactions: "Tutti i movimenti",
    recentError: "I movimenti non sono stati caricati.",
    noTransactionsTitle: "Nessun movimento",
    noTransactionsDescription:
      "Registra una spesa o un'entrata: comparirà qui e nella striscia del mese.",
    transferFrom: (account: string) => `Trasferimento da ${account}`,
    topCategories: "Dove sono andati",
    details: "Dettagli",
    categoriesError: "Le categorie non sono state caricate.",
    noExpenses: "Nessuna spesa questo mese.",
  },

  strip: {
    label: "Il mese giorno per giorno",
    days: "Giorni, si scorrono con le frecce",
    spent: (amount: string) => `${amount} spesi`,
    received: (amount: string) => `${amount} entrati`,
    waitingSince: (day: string) => `in attesa dal ${day}`,
    upcoming: "in arrivo",
    nothingPlanned: "niente in programma",
    noExpenses: "nessuna spesa",
    today: "oggi",
    showTable: "Mostra come tabella",
    upcomingIncome: "Entrata in arrivo",
    expenses: "Spese",
    empty: "Nessun movimento questo mese.",
    day: "Giorno",
    transaction: "Movimento",
  },

  analytics: {
    title: "Analisi",
    description:
      "Leggi il rapporto tra entrate, spese e risparmio per prendere decisioni più consapevoli.",
    loading: "Elaborazione delle analisi…",
    monthIncome: "Entrate mese",
    monthExpenses: "Spese mese",
    savingsRate: "Tasso di risparmio",
    trend: "Andamento ultimi 12 mesi",
    noDataTitle: "Dati insufficienti",
    noDataDescription: "Lo storico comparirà dopo aver registrato i primi movimenti.",
    expenses: "Uscite",
    noExpensesTitle: "Nessuna spesa",
    noExpensesDescription: "Registra qualche uscita per vedere la distribuzione.",
    byCategory: "Dettaglio per categoria",
    byCategoryHint: "Categorie ordinate per incidenza sulla spesa del mese.",
    month: "Mese",
    saved: "Risparmio",
    months: "Mesi, si scorrono con le frecce",
    monthSummary: (month: string, income: string, expenses: string, saved: string) =>
      `${month}: entrate ${income}, uscite ${expenses}, risparmio ${saved}`,
  },

  budgets: {
    title: "Budget e risparmio",
    budgets: "Budget",
    newBudget: "Nuovo budget",
    editBudget: "Modifica budget",
    emptyTitle: "Nessun budget",
    emptyDescription:
      "Imposta un limite mensile o annuale, per tutte le spese o per una categoria.",
    deleteTitle: "Eliminare il budget?",
    deleteMessage: (name: string) =>
      `Il budget “${name}” verrà eliminato definitivamente. I movimenti non cambiano.`,
    deleteConfirm: "Elimina budget",
    year: (year: string) => `Anno ${year}`,
    today: (day: string) => `oggi, ${day}`,
    overLimit: "oltre il limite",
    overThreshold: (percentage: number) => `oltre l'avviso (${percentage}%)`,
    left: "ancora da spendere",
    amountOf: (amount: string, total: string) => `${amount} di ${total}`,
    leftPerDay: (amount: string) => `Restano ${amount} al giorno`,
    otherCategoryHint: "Per un'altra categoria crea un nuovo budget.",
    categoryHint: "Comprende le sottocategorie.",
    limit: "Limite",
    period: "Periodo",
    monthly: "Mensile",
    yearly: "Annuale",
    threshold: "Soglia di avviso (%)",
    thresholdHint: "Da qui in poi la barra cambia colore.",
  },

  goals: {
    title: "Obiettivi di risparmio",
    newGoal: "Nuovo obiettivo",
    editGoal: "Modifica obiettivo",
    emptyTitle: "Nessun obiettivo",
    emptyDescription: "Crea un traguardo per un viaggio, un acquisto o il fondo emergenze.",
    deleteTitle: "Eliminare l'obiettivo?",
    deleteMessage: (name: string, saved: string) =>
      `“${name}” verrà eliminato definitivamente, insieme al risparmio registrato di ${saved}.`,
    deleteConfirm: "Elimina obiettivo",
    reached: "Raggiunto",
    left: "da mettere da parte",
    deposit: "Aggiungi",
    withdraw: "Preleva",
    depositTo: (name: string) => `Aggiungi a ${name}`,
    withdrawFrom: (name: string) => `Preleva da ${name}`,
    nameRequired: "Scrivi un nome",
    namePlaceholder: "Es. Fondo emergenze",
    target: "Importo da raggiungere",
    newTotal: (amount: string) => `Nuovo totale: ${amount}`,
    currentTotal: (amount: string) => `Ora ci sono ${amount}`,
    balanceHint:
      "Il saldo dei conti non cambia: per spostare denaro registra un trasferimento.",
  },

  categories: {
    title: "Categorie e tag",
    description:
      "Dai una struttura ai movimenti per ottenere analisi più leggibili e ricerche immediate.",
    categories: "Categorie",
    categoriesHint: "Classifica entrate e uscite.",
    addCategory: "Categoria",
    emptyTitle: "Nessuna categoria",
    emptyDescription: "Crea categorie personali per organizzare i movimenti.",
    system: "predefinita",
    personal: "personale",
    createBase: "Crea categorie di base",
    baseNames: {
      groceries: "Spesa alimentare",
      home: "Casa",
      transport: "Trasporti",
      eatingOut: "Ristoranti",
      health: "Salute",
      leisure: "Svago",
      salary: "Stipendio",
      otherIncome: "Altre entrate",
    },
    edit: "Modifica",
    editNamed: (name: string) => `Modifica ${name}`,
    editTitle: "Modifica la categoria",
    typeHint: "Il tipo non si può cambiare: ne dipendono i movimenti già registrati.",
    archivedTitle: "Categorie archiviate",
    archivedHint: "Non sono selezionabili nei nuovi movimenti.",
    archivedName: (name: string) => `${name} (archiviata)`,
    archive: "Archivia",
    archiveNamed: (name: string) => `Archivia ${name}`,
    archiveTitle: "Archiviare la categoria?",
    archiveMessage: (name: string) =>
      `“${name}” non sarà più selezionabile; i suoi movimenti la conservano. Potrai ripristinarla dall'elenco delle categorie archiviate.`,
    archiveConfirm: "Archivia categoria",
    newCategory: "Nuova categoria",
    namePlaceholder: "Es. Casa",
    create: "Crea categoria",
    tags: "Tag personali",
    tagsHint: "Etichette trasversali e flessibili.",
    addTag: "Tag",
    noTagsTitle: "Nessun tag",
    noTagsDescription: "Aggiungi un tag come Viaggio, Lavoro o Famiglia.",
    deleteTagNamed: (name: string) => `Elimina tag ${name}`,
    deleteTagTitle: "Eliminare il tag?",
    deleteTagMessage: (name: string) =>
      `“${name}” verrà eliminato definitivamente e tolto da tutti i movimenti che lo usano.`,
    deleteTagConfirm: "Elimina tag",
    newTag: "Nuovo tag",
    tagPlaceholder: "Es. Viaggio",
    createTag: "Crea tag",
  },

  recurring: {
    title: "Movimenti ricorrenti",
    description:
      "Stipendio, affitto, abbonamenti: alla scadenza il movimento viene creato in automatico oppure aspetta la tua conferma.",
    newItem: "Nuova ricorrenza",
    expense: "Spesa",
    frequencies: {
      DAILY: "Ogni giorno",
      WEEKLY: "Ogni settimana",
      MONTHLY: "Ogni mese",
      YEARLY: "Ogni anno",
    },
    emptyTitle: "Nessun movimento ricorrente",
    emptyDescription:
      "Aggiungi le entrate e le spese che si ripetono, come stipendio, affitto o abbonamenti.",
    transaction: "Movimento",
    frequency: "Frequenza",
    nextDate: "Prossima data",
    mode: "Modalità",
    finished: "Conclusa",
    paused: "In pausa",
    toConfirm: "Da confermare",
    automatic: "Automatica",
    withConfirmation: "Con conferma",
    confirm: "Conferma e registra il movimento",
    skip: "Salta questa scadenza",
    pause: "Metti in pausa",
    resume: "Riattiva",
    edit: "Modifica ricorrenza",
    backlogTitle: "Registrare anche gli arretrati?",
    backlogMessage: (count: number) =>
      count === 1
        ? "La data di inizio è passata: entro un'ora verrà registrato 1 movimento."
        : `La data di inizio è passata: entro un'ora inizierà la registrazione di ${count} movimenti.`,
    save: "Salva ricorrenza",
    resumeTitle: "Riattivare la ricorrenza?",
    resumeMessage: (name: string, date: string, count: number) =>
      `“${name}” ha scadenze arretrate dal ${date}: ${
        count === 1
          ? "entro un'ora verrà registrato 1 movimento."
          : `entro un'ora inizierà la registrazione di ${count} movimenti.`
      }`,
    skipTitle: "Saltare la scadenza?",
    skipMessage: (name: string, date: string) =>
      `“${name}” del ${date} non verrà registrato e si passerà alla scadenza successiva. Dall'app non si può tornare indietro.`,
    skipConfirm: "Salta scadenza",
    deleteTitle: "Eliminare la ricorrenza?",
    deleteMessage: (name: string) =>
      `“${name}” verrà eliminata definitivamente e non creerà altri movimenti. Quelli già registrati restano.`,
    deleteConfirm: "Elimina ricorrenza",
    formTitle: "Nuovo movimento ricorrente",
    formDescription:
      "Il primo movimento cade nella data di inizio, poi si ripete con la frequenza scelta.",
    editTitle: "Modifica movimento ricorrente",
    editDescription:
      "Le modifiche valgono dalla prossima scadenza in poi. I movimenti già registrati non cambiano.",
    from: "Dal",
    until: "Fino al (facoltativo)",
    payeePlaceholder: "Es. Affitto",
    note: "Descrizione",
    autoCreate: "Registra in automatico alla scadenza",
    autoCreateHint:
      "Se non è selezionato, il movimento resta da confermare o saltare in questa pagina.",
  },

  settings: {
    title: "Impostazioni",
    description:
      "Valuta di riferimento, fuso orario, sicurezza dell'accesso e tassi di cambio usati per i totali.",
    preferences: "Preferenze",
    preferencesHint:
      "I totali, i budget e i grafici sono espressi nella valuta di riferimento. Mesi e anni iniziano alla mezzanotte del tuo fuso orario.",
    timeZone: "Fuso orario",
    savePreferences: "Salva preferenze",
    currencyTitle: (code: string) => `Passare a ${code}?`,
    currencyMessage: (from: string, to: string) =>
      `Gli importi di budget e obiettivi saranno convertiti da ${from} a ${to} al cambio di oggi. Tornando indietro potrebbero cambiare leggermente.`,
    currencyConfirm: "Cambia valuta",
    saved: "Salvate",
    theme: "Aspetto",
    themeHint:
      "Vale per questo browser. “Dispositivo” segue il tema del telefono o del computer.",
    themeSystem: "Dispositivo",
    themeLight: "Chiaro",
    themeDark: "Scuro",
    currentRates: "Tassi in uso oggi",
    currentRatesHint:
      "Per ogni valuta dei tuoi conti: i tassi manuali hanno la precedenza su quelli di riferimento della Banca Centrale Europea, aggiornati ogni giorno lavorativo.",
    loadingRates: "Caricamento tassi",
    noRatesNeeded: "Tutti i tuoi conti sono già nella valuta di riferimento.",
    rate: "Tasso",
    date: "Data",
    source: "Fonte",
    manual: "Manuale",
    ecb: "BCE",
    noRate: "Nessun tasso: aggiungine uno",
    manualRates: "Tassi manuali",
    manualRatesHint:
      "Utili per valute senza tasso BCE o per usare il cambio effettivo della tua banca. Un tasso vale dalla sua data in poi, finché non ne aggiungi uno più recente.",
    rateFrom: "Da (1 unità)",
    rateTo: "A",
    validFrom: "Valido dal",
    addRate: "Aggiungi tasso",
    loadingManualRates: "Caricamento tassi manuali",
    noManualTitle: "Nessun tasso manuale",
    noManualDescription: "Vengono usati i tassi della BCE.",
    since: (date: string) => `dal ${date}`,
    replaceTitle: "Sostituire il tasso?",
    replaceMessage: (date: string, current: string, next: string) =>
      `Dal ${date} esiste già il tasso ${current}. Verrà sostituito con ${next}.`,
    replaceConfirm: "Sostituisci tasso",
    deleteTitle: "Eliminare il tasso?",
    deleteMessage: (rate: string, date: string) =>
      `Il tasso ${rate} dal ${date} verrà eliminato definitivamente. Totali, budget e grafici potrebbero cambiare.`,
    deleteConfirm: "Elimina tasso",
  },

  password: {
    hintWithCode:
      "Per cambiarla servono la password attuale e un codice della verifica in due passaggi.",
    hint: "Per cambiarla serve la password attuale. Se attivi la verifica in due passaggi, servirà anche un codice.",
    change: "Cambia password",
    changed: "Password cambiata. Le altre sessioni sono state chiuse.",
    description: (min: number) =>
      `Almeno ${min} caratteri; le password più comuni non sono accettate. Dopo il cambio, le altre sessioni aperte vengono chiuse.`,
    current: "Password attuale",
    new: "Nuova password",
    repeat: "Ripeti la nuova password",
    mismatch: "Le due nuove password non coincidono.",
  },

  twoFactor: {
    title: "Verifica in due passaggi",
    description:
      "All'accesso, oltre alla password, viene chiesto un codice generato da un'app di autenticazione (Google Authenticator, 1Password, Authy e simili).",
    enabled: "Attiva",
    disabled: "Non attiva",
    codesLeft: (count: number) => `Codici di recupero non ancora usati: ${count}.`,
    codesLow: "Generane di nuovi prima di restare senza.",
    newCodes: "Nuovi codici di recupero",
    disable: "Disattiva",
    start: "Attiva la verifica in due passaggi",
    confirmPassword: "Conferma la password",
    continue: "Continua",
    qrCode: "Codice QR da inquadrare con l'app di autenticazione",
    stepOpen: "Apri l'app di autenticazione e aggiungi un nuovo account.",
    stepScan: "Inquadra il codice QR, oppure inserisci a mano la chiave qui sotto.",
    stepCode: "Scrivi il codice a 6 cifre che l'app mostra.",
    appCode: "Codice dall'app",
    enable: "Attiva",
    disableHint:
      "Disattivandola, l'accesso richiederà solo la password e le altre sessioni aperte verranno chiuse.",
    regenerateHint: "I codici di recupero attuali smetteranno di funzionare.",
    anyCode: "Codice dall'app o di recupero",
    regenerate: "Genera nuovi codici",
    saveCodes:
      "Salva questi codici in un posto sicuro, per esempio un gestore di password. Servono se perdi il telefono: ognuno vale una sola volta e non verranno più mostrati.",
    copy: "Copia",
    copied: "Copiati",
    download: "Scarica",
    codesSaved: "Ho salvato i codici",
  },

  errors: {
    generic: "Operazione non riuscita. Riprova.",
    network: "Il server non risponde: controlla la connessione e riprova.",
    invalidData: "Alcuni dati non sono validi: controllali e riprova.",
    tooManyAttempts: "Troppi tentativi: riprova più tardi.",
    retryInMinutes: (minutes: number) =>
      `Troppi tentativi: riprova tra ${minutes === 1 ? "un minuto" : `${minutes} minuti`}.`,
    retryInHours: (hours: number) =>
      `Troppi tentativi: riprova tra circa ${hours === 1 ? "un'ora" : `${hours} ore`}.`,
  },

  apiErrors: {
    "An unexpected error occurred": "Operazione non riuscita. Riprova.",
    "An account with this email already exists": "Esiste già un account con questa email.",
    "This password is too common, choose another one":
      "Questa password è tra le più usate e facili da indovinare: scegline un'altra.",
    "The password cannot be the email address": "La password non può essere l'indirizzo email.",
    "The new password must be different from the current one":
      "La nuova password deve essere diversa da quella attuale.",
    "Authentication code required": "Inserisci il codice dell'app o un codice di recupero.",
    "Invalid email or password": "Email o password non corretta.",
    "Account is currently inactive": "Questo account non è attivo.",
    "Account is inactive": "Questo account non è attivo.",
    "Incorrect password": "Password non corretta.",
    "Invalid authentication code": "Codice non valido o già usato.",
    "Login expired, sign in again": "Accesso scaduto: inserisci di nuovo email e password.",
    "Session expired, please login again": "Sessione scaduta: accedi di nuovo.",
    "Start the two-factor setup first": "Avvia di nuovo l'attivazione.",
    "Two-factor authentication is already enabled": "La verifica in due passaggi è già attiva.",
    "Two-factor authentication is not enabled": "La verifica in due passaggi non è attiva.",
    "Two-factor authentication is not configured on this server":
      "La verifica in due passaggi non è disponibile su questo server.",
    "Two-factor authentication is temporarily unavailable":
      "La verifica in due passaggi non è disponibile al momento.",
    "Account not found": "Il conto non esiste più.",
    "Category not found": "La categoria non esiste più.",
    "Tag not found": "Il tag non esiste più.",
    "Transaction not found": "Il movimento non esiste più.",
    "Recurring transaction not found": "La ricorrenza non esiste più.",
    "Budget not found": "Il budget non esiste più.",
    "Savings goal not found": "L'obiettivo non esiste più.",
    "Exchange rate not found": "Il tasso non esiste più.",
    "Source and destination accounts must be different":
      "Il conto di destinazione deve essere diverso da quello di partenza.",
    "Withdrawal amount exceeds current savings goal balance":
      "L'importo supera quanto c'è nell'obiettivo.",
    "The savings goal balance would be too large": "Il totale dell'obiettivo sarebbe troppo grande.",
    "Recurring transaction is finished: no occurrences left before end_date":
      "La ricorrenza è conclusa: non ci sono altre scadenze.",
    "next_execution_date cannot be after end_date":
      "La prossima data non può essere successiva alla data di fine.",
    "Recurring transaction is not active": "La ricorrenza è in pausa.",
    "Recurring transaction is not due yet": "La ricorrenza non è ancora in scadenza.",
    "This occurrence has already been handled or moved":
      "Questa scadenza è già stata gestita o spostata.",
    "No exchange rate to convert budgets and savings goals into the new currency":
      "Manca il cambio per convertire budget e obiettivi. Aggiungi un tasso tra le due valute, poi riprova.",
    "A budget or savings goal would be too large in the new currency":
      "Un budget o un obiettivo sarebbe troppo grande nella nuova valuta.",
  },
};

export type Messages = typeof it;
