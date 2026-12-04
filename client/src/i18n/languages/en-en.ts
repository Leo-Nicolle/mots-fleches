// import enLocale from "element-plus/lib/locale/lang/en"

export const lang = {
  editor: {
    help: "Help",
    steps: "Grid steps",
    legend: "Possible words per cell",
    heat: {
      high: "200 words or more",
      mid: "50 to 200",
      low: "fewer than 50",
      none: "none",
    },
    count: {
      letters: "{done} / {total} letters",
      arrows: "{done} / {total} arrows",
      definitions: "{done} / {total} written",
      points: "{n} issue | {n} issues",
      ok: "nothing to fix",
    },
    impossible: "{n} impossible word | {n} impossible words",
    saved: "saved",
    userAt: "{name} is at {cell}",
  },
  fill: {
    eyebrow: "Step 1 · {done} / {total} letters",
    modeLabel: "Fill mode",
    byHand: "By hand",
    byTheme: "By theme",
    emptyTitle: "Empty grid",
    emptyText: "All {n} cells are free. Click a cell, or start from one of these three doors.",
    startTheme: "Start from a theme",
    startThemeDesc: "Give a few words; the solver points to the cells where they fit.",
    startLongest: "Start with {slot}",
    startLongestDesc: "The longest word: {n} letters, it fixes the most crossings.",
    fillAll: "Fill the whole grid",
    fillAllDesc: "The solver proposes a complete grid; you validate it.",
    definitionCell: "Cell {cell}: clue cell",
    definitionCellHint: "Its arrows and text are set in the next steps.",
    pickCell: "Click a cell of the grid to see the words that fit.",
    currentWord: "Current word",
    horizontal: "horizontal",
    vertical: "vertical",
    letters: "{n} letters",
    imposedBy: "{letter} set by",
    options: "Search options",
    crossings: "Account for crossings",
    order: "Order",
    orderings: {
      best: "best",
      alpha: "A → Z",
      "inverse-alpha": "Z → A",
      random: "random",
    },
    candidates: "Possible words",
    possibleWords: "{n} possible word | {n} possible words",
    hoverPreview: "hover = preview on the grid",
    searching: "Searching…",
    noCandidates: "No word fits here.",
    seeMore: "Show {n} more",
    completeRest: "Complete the rest",
    column: "column {n}",
    row: "row {n}",
    playableHint: "Under each cell: letters still playable.",
    noLetter: "No letter fits in cell {n} any more",
    imposes: "sets {letter}",
    noWordFits: "No {n}-letter word fits.",
    waysOut: "Three ways out",
    letSolver: "Let the solver take over",
    letSolverDesc: "It looks for a complete grid starting from the current one.",
    changeWord: "Change a word myself",
    changeWordDesc: "Reopens {word} with its possible words.",
    putDefinition: "Put a clue cell at {cell}",
    putDefinitionDesc: "The blocked cell becomes a clue cell and splits the word in two.",
  },
  arrows: {
    eyebrow: "Step 2 · {done} / {total} arrows",
    cell: "Cell {cell}",
    clues: "{n} clue(s)",
    right: "Right exit",
    bottom: "Bottom exit",
    none: "none",
    set: "set",
    straight: "Straight",
    bent: "Bent",
    noneOption: "None",
    nowhere: "No word starts on this side",
    feeds: "feeds {slot}, {n} letters",
    noExit: "No word can start on this side.",
    pickDefinition: "Click a clue cell to set its arrows.",
    missing: "{n} word without arrow | {n} words without arrow",
    proposeHint: "{n} arrow has only one possible place. | {n} arrows have only one possible place.",
    noProposal: "Place them by hand: several cells could hold them.",
    propose: "Add the arrow | Add the {n} arrows",
    extra: "{n} word gets several arrows | {n} words get several arrows",
    next: "Go to clues",
  },
  definitions: {
    eyebrow: "Step 3 · {done} / {total} written",
    previous: "Previous clue",
    next: "Next clue",
    counter: "Clue {i} / {n}",
    textOf: "Clue text for {word}",
    chars: "{n} chars",
    lines: "{n} line | {n} lines",
    split: "Split",
    suggestions: "Dictionary suggestions",
    pick: "Pick a clue in the list.",
    noClue: "Add arrows first: each arrow needs a clue.",
    all: "All clues",
    toWrite: "{n} to write | {n} to write",
    empty: "to write",
  },
  check: {
    eyebrow: "Step 4 · {n} issue to fix | Step 4 · {n} issues to fix",
    allGood: "Step 4 · all good",
    running: "Checking…",
    nothing: "Nothing to report: the grid is complete and consistent.",
    impossible: "{slot} impossible",
    blocking: "blocking",
    problems: {
      unknown: "{n} unknown word | {n} unknown words",
      noarrow: "{n} word without arrow | {n} words without arrow",
      "too-many-arrows": "{n} word with several arrows | {n} words with several arrows",
      nodef: "{n} empty clue | {n} empty clues",
      incomplete: "{n} incomplete word | {n} incomplete words",
    },
    unknownTitle: "Add to the dictionary",
    unknownHint: "An added word is no longer reported as unknown.",
    exportAnyway: "You can still export with unresolved issues.",
    exportAnywayBtn: "Export anyway",
    legend: {
      unknown: "unknown",
      incomplete: "incomplete",
      noarrow: "no arrow",
      nodef: "no clue",
    },
  },
  export: {
    eyebrow: "Step 5",
    unresolved: "{n} issue is not resolved | {n} issues are not resolved",
    unresolvedHint: "You can export anyway.",
    review: "Review the issues",
    content: "Content",
    emptyGrid: "Empty grid",
    solutions: "Solutions",
    advanced: "Advanced options",
    format: "Format",
    formatFromStyle: "The format comes from the print style.",
    editStyle: "Edit the style",
    printHint: "Print opens the grid, solutions and index; choose “Save as PDF” in the print dialog.",
  },
  list: {
    myGrids: "My grids",
    subtitle: "Each grid reopens at the step where you left it.",
    booksSubtitle: "Gather grids to export them together.",
    stylesSubtitle: "Print styles for your grids and their solutions.",
    filter: "Filter",
    filters: {
      all: "All",
      "in-progress": "In progress",
      ready: "Ready",
      blocked: "Blocked",
    },
    status: {
      "in-progress": "In progress",
      ready: "Ready",
      blocked: "Blocked",
    },
  },
  steps: {
    fill: "Fill",
    arrows: "Arrows",
    definitions: "Clues",
    check: "Check",
    export: "Export",
  },
  nav: {
    main: "Main",
    more: "More links",
    grids: "Grids",
    styles: "Styles",
    solutions: "Solutions",
    words: "Words",
    about: "About",
    fonts: "Fonts",
    book: "Book",
    books: "Books",
    changelog: "Changelog",
  },
  buttons: {
    select: "Select",
    changeLanguage: "change language",
    delete: "Delete",
    create: "Create",
    yes: "Yes",
    no: "No",
    exit: "Log out",
    login: "Log in",
    newGrid: "New grid",
    newBook: "New book",
    createFirstGrid: "Create your first grid",
    newStyle: "New style",
    reset: "Reset",
    zoom: "Zoom",
    print: "Print",
    exportsvg: "Export SVG",
    support: "Support MotsFlex",
    cancel: "Cancel",
    ok: "Ok",
    download: "Download",
    uploadGrids: "Upload grids",
    uploadWords: "Upload words",
    dragdrop: "Drag files here (or click)",
    here: "here",
    importGrid: "Import grid (JSON)",
  },
  errors: {
    "no-horizontal-arrow": "No horizontal arrow",
    "no-vertical-arrow": "No vertical arrow",
    "incomplete-word": "Incomplete word",
    "no-definition": "No definition found",
    invalidJson: "Invalid JSON",
    importFailed: "Import failed",
  },
  titles: {
    newFont: "New Font",
  },
  suggestions: {
    results: "Results",
  },
  forms: {
    jsonContent: "JSON content",
    jsonPlaceholder: "Paste your grid JSON here...",
    title: "Title",
    options: "Options",
    default: "Default",
    solutions: "Solutions",
    gridSize: "Grid size",
    comment: "Comment",
    rows: "Rows",
    cols: "Columns",
    name: "Name",
    cellSize: "Cell size",
    borderSize: "Line size",
    borderColor: "Line color",
    outerBorders: "Outer borders",
    borders: "Borders",
    texts: "Texts",
    highlight: "Highlight",
    splits: "Splits",
    spaces: "Spaces",
    fills: "Fills",
    outBorderSize: "Border size",
    outBorderColor: "Border color",
    spaceWidth: "Space size",
    definitions: "Definitions",
    arrows: "Arrows",
    size: "Size",
    color: "Color",
    backgroundColor: "Background color",
    format: "Format",
    width: "Width",
    height: "Height",
    margins: "Margins",
    margin: "Margin",
    align: "Alignment",
    pagination: "Pagination",
    left: "Left",
    center: "Center",
    startIndex: "First page index",
    top: "Top",
    right: "Right",
    bottom: "Bottom",
    solutionsGrid: "Grilles de Solution",
    gridNum: "Grid Index",
    wordIndex: "Index",
    font: "Font",
    add: "Add",
    addWord: "Add word",
    ban: "Ban",
    bannedwords: "Banned words",
    banword: "Ban word",
    delete: "Delete",
    deleteWord: "Delete word",
    myWords: "My words",
    grid: "Grid",
    wordLength: "Words Length",
    randomize: "Randomize",
    fontFamily: "Font family",
    fontWeight: "Font weight",
    offset: "Offset",
    styles: "Styles",
    solutionStyles: "Solution styles",
    lineSpacing: "Line spacing",
    baselineShift: "Baseline",
    alignmentBaseline: "Alignment",
    copy: "Copy",
    reuse: "Reuse",
    move: "Move",
    mode: "Mode",
    target: "Target Book",
    addWords: "Add words",
    orientation: "Orientation",
    portrait: "Portrait",
    landscape: "Landscape",
  },
  tooltips: {
    incomplete: "is incomplete",
    nodef: "has no definition",
    noarrow: "has no arrow",
    toomanyarrows: "has too many arrows",
    add: "Add {word} to dictionary",
    loading: "Loading...",
    mode: "Editor mode (Free / Check / Heatmap)",
    direction: "Typing direction",
    autoLayout: "Auto-wrap definition text to fit the cell",
    autoLayoutNew: "New! Auto-wrap definition text to fit the cell — give it a try",
    method: "Suggestion mode",
    ordering: "Suggestion ordering",
    reset: "Reset arrows",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    gridSettings: "Grid settings",
    help: "Keyboard shortcuts",
    cellSize: "Size of each cell when printed",
    borderSize: "Thickness of the cell borders",
    outBorderSize: "Thickness of the outer border",
    spaceWidth: "Width of the gap between words",
  },
  shortcuts: {
    title: "Keyboard shortcuts",
    moveAround: "Move around the grid",
    setDirection: "Change typing direction",
    toggleDefinition: "Turn a cell into a definition",
    exitDefinition: "Exit a definition",
    horizontalSplit: "Add a horizontal space",
    verticalSplit: "Add a vertical space",
    switchMethod: "Switch suggestion mode",
    cycleOrdering: "Cycle suggestion ordering",
  },
  empty: {
    title: "Nothing here yet",
    hint: "Click Create to get started, or import existing grids.",
  },
  collab: {
    present: "People here",
    connected: "Connected",
    connecting: "Connecting…",
    disconnected: "Disconnected",
  },
  modals: {
    bookTitle: "Book",
    copyTitle: "Copy grids",
    style: "Style Settings",
  },
  alert: {
    wrongpassword: "Wrong password or email",
    passwordsdontmatch: "Passwords don't match",
    passwordtooshort: "Password too short, minimum 6 characters",
    noGrid:
      "You don't have any grid yet, please create one before modify styles.",
    registerfailed: "Registration failed.",
    captcharequired: "Please complete the captcha.",
    serverUnreachable: "Could not reach the server. Check your connection and try again.",
    tooManyAttempts: "Too many attempts. Please wait a few minutes and try again.",
    resettokeninvalid: "This reset link is invalid or has expired.",
    passwordresetsuccess: "Your password has been reset. Please sign in.",
  },
  login: {
    title: "Login",
    emal: "Email",
    password: "Password",
    forgotPassword: "Forgot password?",
    sendResetLink: "Send reset link",
    login: "Login",
    register: "Register",
    localMode: "Continue without account",
    githubLogin: "Login with Github",
  },
  account: {
    savedLocally: "Saved on this device",
    synced: "Synced to cloud",
    syncCta: "Create an account to access your grids from any device",
  },
  register: {
    title: "Register",
    pseudo: "Username",
    pseudoPlaceholder: "Choose a username",
    email: "Email",
    password: "Password",
    confirmPassword: "Confirm password",
    send: "Register",
    cancel: "Cancel",
  },
  sentemail: {
    title: "Email sent",
    message:
      "An email has been sent to {email}. Please follow the instructions in the email to complete the registration process.",
    redirect: "Go to login page",
  },
  passwordreset: {
    title: "Reset password",
    submit: "Reset password",
    invalidToken: "This reset link is invalid or has expired.",
    success: "Password reset, redirecting to login...",
  },
  logout: {
    waiting: "Waiting for logout...",
    success: "Logout successful",
  },
  modes: {
    normal: "Free",
    check: "Check",
    heatmap: "Heatmap",
    normalDesc: "Free editing",
    checkDesc: "Highlight errors in the grid",
    heatmapDesc: "Word probability heatmap",
    theme: "Theme",
    themeDesc: "Fill by theme",
    suggestedCheck: "Grid complete — switch to Check mode",
  },
  theme: {
    placeholder: "e.g. wild animals",
    autocomplete: "Autocomplete",
    noResults: "No theme word fits the grid.",
    finish: "Finish grid",
    deadEnd: "Could not finish: dead end.",
    heatHint: "Warmer cells are more constrained — complete them first.",
    possibilities: "Options left after this word (higher is better)",
    deadEndWord: "This word leads to a dead end.",
    checking: "Checking the grid can still be completed…",
    placeDeadEnd: "This word can't be completed.",
    step: "Step",
    deepen: "Deepen",
    recommended: "Recommended slot:",
    regenerate: "Regenerate",
    skip: "Skip",
    lock: "Lock",
    noMoreSlots: "No more slots to fill.",
    themeExhausted: "No theme word fits anymore — switch to Deepen to finish.",
    completeRest: "Complete the rest",
    findBetter: "Find better",
    accept: "Accept",
    acceptOne: "Accept one",
    undo: "Undo",
    searchHarder: "Search harder",
    depth: "depth",
    solutionsFound: "solutions",
    bestQuality: "best quality",
  },
  help: {
    copygrid: "Duplicate the grid into annother grid",
    movegrid: "Move the grid into annother book",
    reusegrid:
      "Reuse the grid into annother book (editing in one book will edit in the other)",
  },
  plans: {
    title: "Choose Your Plan",
    confirmationTitle: "Confirm your choice",
    proceedToPayment: "Proceed to payment",
    confirmationMessage: "Are you sure of your choice?",
    goBack: "Go back",
    select: "Select Plan",
    limits: {
      grids: "Max grids",
      custom_words: "Max words",
      styles: "Max styles",
      books: "Max books",
      word_lists: "Max word lists",
      max_list_size: "Max words per list",
    },
    billing: {
      monthly: "Monthly",
      yearly: "Yearly",
    },
  },
  billing: {
    completeYourPurchase: "Complete Your Purchase",
    billingDetails: "Billing Details",
    paymentDetails: "Payment Details",
    name: "Name",
    email: "Email",
    address: "Address",
    city: "City",
    zip: "ZIP Code",
    cardNumber: "Card Number",
    expiry: "Expiry Date",
    cvc: "CVC",
    requiredField: "This field is required",
    invalidEmail: "Invalid email address",
    invalidCardNumber: "Invalid card number",
    invalidExpiry: "Invalid expiry date",
    invalidCVC: "Invalid CVC",
  },
  groups: {
    title: "Groups",
    create: "New Group",
    createTitle: "Create a Group",
    editTitle: "Edit Group",
    name: "Name",
    description: "Description",
    members: "members",
    membersTitle: "Members",
    addMember: "Add a Member",
    memberEmailPlaceholder: "member{'@'}example.com",
    add: "Add",
    removeMember: "Remove",
    edit: "Edit",
    delete: "Delete",
    leave: "Leave",
    empty: "You are not in any group yet.",
    deleteTitle: "Delete group",
    deleteConfirm: "Delete group \"{name}\"? This cannot be undone.",
    leaveTitle: "Leave group",
    leaveConfirm: "Leave group \"{name}\"?",
    filterMine: "My {resource}",
    share: "Share with group",
    notShared: "Not shared",
    sharedWith: "Shared with",
    readOnly: "Read-only",
    roles: {
      owner: "Owner",
      admin: "Admin",
      member: "Member",
    },
  },
  profile: {
    title: "Profile",
    email: "Email",
    pseudo: "Username",
    pseudoPlaceholder: "Your username",
    savePseudo: "Save username",
    changePassword: "Change Password",
    currentPassword: "Current Password",
    newPassword: "New Password",
    confirmPassword: "Confirm Password",
    updatePassword: "Update Password",
    billingDetails: "Billing Details",
    billingName: "Name",
    billingEmail: "Email",
    billingAddress: "Address",
    billingCity: "City",
    billingZip: "ZIP Code",
    save: "Save",
  },
  home: {
    nav: {
      welcome: "Welcome",
      wcid: "What can it do?",
      gridfilling: "Grid filling up",
      definitionediting: "Definition editing",
      checkmode: "Check mode",
      styling: "Styling",
      printing: "Printing",
      howtouse: "How to use it?",
      account: "Do I need an account?",
      grideditor: "How to use the Editor?",
      resize: "How to resize the grid?",
      customwords: "How to add custom words?",
      suggestions: "How suggestions work?",
      heatmap: "What is the heatmap?",
      languages: "Languages",
      langsupport: "Which languages?",
      langswitch: "How to change language?",
      about: "About",
      why: "Why MotsFlex?",
      who: "Who is behind it?",
      contribute: "How to contribute?",
      support: "Support MotsFlex",
    },
    welcome: {
      title: "Welcome to MotsFlex!",
      p: "MotsFlex is an open source tool to help you create and print Crosswords",
    },
    wcid: `MotsFlex is a Crosswords creation tool. It helps you filling up
            the grid with words, and then export it as a PDF file. It can even
            generate words index and solution pages for you.`,
    gridfilling: `MotsFlex has a powefull suggestion engine, which helps you filling
        up the grid without efforts. Everytime you modify the grid, it tries
        to find the words that fit the best into the grid, and proposes them
        to you. You can add your own custom words to the generation engine.`,
    definitionediting: `MotsFlex allows you to edit your definition, and place arrows for
        it`,
    checkmode: `Once you are in check mode, MotsFlex will look for errors in your
        grid: incomplete or unknown words, words without a definition,
        etc.`,
    styling: `You can customize the style of your crossword, by changing the
        colors, fonts, line width etc. Pretty much everything !`,
    printing: `MotsFlex allows you to print your grids as SVG or PDF. It also
        generates a solution page for you, with the grids and the words
        index. You can define styles for the solution page, change the
        layout of the grids, change the font of the words index, etc.`,

    howtouse: ` In this section you will find all you need to understand how
        MotsFlex works and how to use it.`,
    account: `
        No, you don't need an account to use MotsFlex. You can just click
        on
        <em>continue without account</em> and start using it. The only
        difference when you create an account is that your grids get saved
        on the server, so you can access them from any device.
        `,
    grideditor: {
      p: `The editor is the main part of MotsFlex. It has many features and
            shortcuts, which are listed below.`,
      list: `<li>
                <b>Turn a cell into definition:</b> Press
                <kbd class="kbc-button">Esc</kbd>. Press again to turn it back
                to a normal cell.
              </li>
              <li>
                <b>Split a definition cell:</b> Jump a line, you will see a
                second button to set arrows. You wont see the split while you
                are focused on the definition cell.
              </li>
              <li>
                <b>Move around in the grid:</b> Press
                <kbd class="kbc-button">&uarr;</kbd>
                <kbd class="kbc-button">&larr;</kbd>
                <kbd class="kbc-button">&rarr;</kbd>
                <kbd class="kbc-button">&darr;</kbd>
                When you are in a definition cell, you can also press
                <kbd class="kbc-button">Ctrl</kbd> +<kbd class="kbc-button"
                  >Enter</kbd
                >
                to move to the next cell.
              </li>
              <li>
                <b>Add a space in a word:</b> Press
                <kbd class="kbc-button">&#124;</kbd> for vertical space, or
                <kbd class="kbc-button">&#95;</kbd> for horizontal space.
              </li>
              <li>
                <b>Switch between suggestion modes:</b> Press
                <kbd class="kbc-button">Space</kbd>.
              </li>
              <li>
                <b>Switch between ordering modes:</b> Press
                <kbd class="kbc-button">&gt;</kbd> or
                <kbd class="kbc-button">&lt;</kbd> .
              </li>
                `,
    },
    resize: {
      p: `Resize can mean many things, here are all the answers to this
            topic.`,
      list: `              <li>
            <b>Add/Remove lines and columns:</b> When you are in the editor,
            click on <b class="icontext">&#9881;</b> in the left panel.
          </li>
          <li>
            <b>Make the cells bigger/smaller:</b> In the Editor, you can
            zoom in/out with the
            <em class="icontext"> + </em>/<em class="icontext">
              -
            </em>
            buttons in the bottom right of the screen.
          </li>
          <li>
            <b>Make the cells bigger/smaller when printing:</b> You will
            need to go to the Styles page, and change the
            <em>Cell size</em> property.
          </li>`,
    },
    customwords: `Just got to the <em>Words</em> page, and add your words. You can
        also delete them from there. You cannot modify the base
        dictionnary though.
        You might need to refresh the page to get thoose words in your suggestions.`,
    suggestions: {
      one: "Theere are two suggestion modes:",
      two: "and",
      three: `
          The first one will
          suggest you words that fit in the grid and try to don't block you
          in the next steps.In this mode, you can sort words by
        <em>score</ em >: The first words in the list will be less likely to
          block you.The second mode just suggest you words that fit in the
          grid.
          `,
    },
    heatmap: `
    Everytime you change something in the grid, the heatmap is
    regenerated at the same time as the suggestions for Hammer mode.
    It can take a while when the grid is empty, because there are a
    lot of possibilities, but as you are filling up the grid it
    becomes super fast.<br />
    The heatmap is a representation of the number of words that can
    fit in each cell. The more blue the cell is, the more words can
    fit in it, the more red the cell is, the less words can fit in it.
    It is advisable to fill up first the most red cells.

    `,
    languages: `
    For now MotsFlex only supports Français, Español and English. If
    you want to add a new language, please open an issue on
    <a href="https://github.com/Leo-Nicolle/mots-fleches/issues"
      >here</a
    >.`,
    langswitch: {
      one: `Just click on the`,
      two: `icon on the top right of the screen and select the language you want.`,
    },
    about: `Mots flex is an Open Source project (MIT licence). You can find
    the code
    <a href="https://github.com/Leo-Nicolle/mots-fleches"> here</a>.`,
    why: `
    It all started with a friend wanting to create crossword puzzles. When I saw her doing it
    by hand, I started too look on internet for a tool to generate crosswords. I was surprised to see tat
    there were only paying solutions, or small free tools that would create sparse crosswords or withoout
    printing features etc. Well there were clearly a lack of tool in that field.
    So I started to create MotsFlex, as a suggestions engine at first. A few months later,
    I injured myself doing woodworking. I was stuck at home with a hand in a cast, and I needed
    to do something. During three weeks I added more features, and published it online.
    Since, my hand is back to life, and I continue maintaining and making evolve MotsFlex.
    `,
    who: `
    For now there is only me. But if you want to contribute, you are more than welcome !
    `,
    contribute: `
    You can contribute in many ways:
    <ul>
      <li>
        <b>Code:</b> You can find the code
        <a href="https://github.com/Leo-Nicolle/mots-fleches">here</a>. Follow the instructions in the <em>README</em>
        to install the project locally. Then you can open a pull request with your changes.
      </li>
      <li>
        <b>Report a bug:</b> You can open an issue <a href="https://github.com/Leo-Nicolle/mots-fleches/issues">here</a>.
      </li>
    </ul>
    `,
    support: `
    MotsFlex is free fow now, and the local mode will remain free, but the online accounts might
    end up to cost me money. I host the grids on <a href="https://supabase.com/"> Supabase</a>,
    for now MotsFlex is on the free tier, but if the number of users increase, I will have to pay
    for it. So if you want to support MotsFlex, you can: <a href="https://www.buymeacoffee.com/nicolleleo">Buy me a beer</a>.
    I will drink it to your health!
    `,
  },
};
