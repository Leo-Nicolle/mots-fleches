// import enLocale from "element-plus/lib/locale/lang/en"

export const lang = {
    editor: {
        help: "Ayuda",
        steps: "Pasos de la cuadrícula",
        legend: "Palabras posibles por casilla",
        heat: {
            high: "200 palabras o más",
            mid: "de 50 a 200",
            low: "menos de 50",
            none: "ninguna",
        },
        count: {
            letters: "{done} / {total} letras",
            arrows: "{done} / {total} flechas",
            definitions: "{done} / {total} escritas",
            points: "{n} punto | {n} puntos",
            ok: "nada que corregir",
        },
        impossible: "{n} palabra imposible | {n} palabras imposibles",
        saved: "guardado",
        userAt: "{name} está en {cell}",
    },
    fill: {
        eyebrow: "Paso 1 · {done} / {total} letras",
        modeLabel: "Modo de relleno",
        byHand: "A mano",
        byTheme: "Por tema",
        emptyTitle: "Cuadrícula vacía",
        emptyText: "Las {n} casillas están libres. Haz clic en una casilla o empieza por una de estas tres opciones.",
        startTheme: "Partir de un tema",
        startThemeDesc: "Da algunas palabras; el solucionador señala las casillas donde caben.",
        startLongest: "Empezar por la {slot}",
        startLongestDesc: "La palabra más larga: {n} letras, fija más cruces.",
        fillAll: "Rellenar toda la cuadrícula",
        fillAllDesc: "El solucionador propone una cuadrícula completa; tú la validas.",
        definitionCell: "Casilla {cell}: casilla de definición",
        definitionCellHint: "Sus flechas y su texto se ajustan en los pasos siguientes.",
        pickCell: "Haz clic en una casilla para ver las palabras que caben.",
        currentWord: "Palabra actual",
        horizontal: "horizontal",
        vertical: "vertical",
        letters: "{n} letras",
        imposedBy: "{letter} impuesta por",
        options: "Opciones de búsqueda",
        crossings: "Tener en cuenta los cruces",
        order: "Orden",
        orderings: {
            best: "mejores",
            alpha: "A → Z",
            "inverse-alpha": "Z → A",
            random: "azar",
        },
        candidates: "Palabras posibles",
        possibleWords: "{n} palabra posible | {n} palabras posibles",
        hoverPreview: "pasar el ratón = vista previa",
        searching: "Buscando…",
        noCandidates: "Ninguna palabra cabe aquí.",
        seeMore: "Ver {n} más",
        completeRest: "Completar el resto",
        column: "columna {n}",
        row: "fila {n}",
        playableHint: "Bajo cada casilla: letras aún posibles.",
        noLetter: "Ya no cabe ninguna letra en la casilla {n}",
        imposes: "impone {letter}",
        noWordFits: "No cabe ninguna palabra de {n} letras.",
        waysOut: "Tres salidas",
        letSolver: "Dejar que el solucionador siga",
        letSolverDesc: "Busca una cuadrícula completa a partir del estado actual.",
        changeWord: "Cambiar una palabra yo mismo",
        changeWordDesc: "Reabre {word} con sus palabras posibles.",
        putDefinition: "Poner una definición en {cell}",
        putDefinitionDesc: "La casilla bloqueada pasa a ser de definición y corta la palabra en dos.",
    },
    arrows: {
        eyebrow: "Paso 2 · {done} / {total} flechas",
        cell: "Casilla {cell}",
        clues: "{n} definición(es)",
        right: "Salida derecha",
        bottom: "Salida inferior",
        none: "ninguna",
        set: "puesta",
        straight: "Recta",
        bent: "Acodada",
        noneOption: "Ninguna",
        nowhere: "Ninguna palabra empieza por este lado",
        feeds: "alimenta {slot}, {n} letras",
        noExit: "Ninguna palabra puede salir por este lado.",
        pickDefinition: "Haz clic en una casilla de definición para ajustar sus flechas.",
        missing: "{n} palabra sin flecha | {n} palabras sin flecha",
        proposeHint: "{n} flecha solo tiene un sitio posible. | {n} flechas solo tienen un sitio posible.",
        noProposal: "Colócalas a mano: varias casillas podrían llevarlas.",
        propose: "Proponer la flecha | Proponer las {n} flechas",
        extra: "{n} palabra recibe varias flechas | {n} palabras reciben varias flechas",
        next: "Pasar a las definiciones",
    },
    definitions: {
        eyebrow: "Paso 3 · {done} / {total} escritas",
        previous: "Definición anterior",
        next: "Definición siguiente",
        counter: "Definición {i} / {n}",
        textOf: "Texto de la definición de {word}",
        chars: "{n} car.",
        lines: "{n} línea | {n} líneas",
        split: "Separar",
        suggestions: "Sugerencias del diccionario",
        pick: "Elige una definición en la lista.",
        noClue: "Pon primero las flechas: cada flecha pide una definición.",
        all: "Todas las definiciones",
        toWrite: "{n} por escribir | {n} por escribir",
        empty: "por escribir",
    },
    check: {
        eyebrow: "Paso 4 · {n} punto por resolver | Paso 4 · {n} puntos por resolver",
        allGood: "Paso 4 · todo en orden",
        running: "Verificando…",
        nothing: "Nada que señalar: la cuadrícula está completa y es coherente.",
        impossible: "{slot} imposible",
        blocking: "bloqueante",
        problems: {
            unknown: "{n} palabra desconocida | {n} palabras desconocidas",
            noarrow: "{n} palabra sin flecha | {n} palabras sin flecha",
            "too-many-arrows": "{n} palabra con varias flechas | {n} palabras con varias flechas",
            nodef: "{n} definición vacía | {n} definiciones vacías",
            incomplete: "{n} palabra incompleta | {n} palabras incompletas",
        },
        unknownTitle: "Añadir al diccionario",
        unknownHint: "Una palabra añadida ya no se marca como desconocida.",
        exportAnyway: "Puedes exportar aunque queden puntos por resolver.",
        exportAnywayBtn: "Exportar de todos modos",
        legend: {
            unknown: "desconocida",
            incomplete: "incompleta",
            noarrow: "sin flecha",
            nodef: "sin definición",
        },
    },
    export: {
        eyebrow: "Paso 5",
        unresolved: "{n} punto sin resolver | {n} puntos sin resolver",
        unresolvedHint: "Puedes exportar de todos modos.",
        review: "Revisar los puntos",
        content: "Contenido",
        emptyGrid: "Cuadrícula vacía",
        solutions: "Soluciones",
        advanced: "Opciones avanzadas",
        format: "Formato",
        formatFromStyle: "El formato viene del estilo de impresión.",
        editStyle: "Editar el estilo",
        printHint: "Imprimir abre la cuadrícula, las soluciones y el índice; elige «Guardar como PDF» en el diálogo de impresión.",
    },
    list: {
        myGrids: "Mis cuadrículas",
        subtitle: "Cada cuadrícula se reabre en el paso donde la dejaste.",
        booksSubtitle: "Reúne cuadrículas para exportarlas juntas.",
        stylesSubtitle: "Estilos de impresión de tus cuadrículas y sus soluciones.",
        filter: "Filtrar",
        filters: {
            all: "Todas",
            "in-progress": "En curso",
            ready: "Listas",
            blocked: "Bloqueadas",
        },
        status: {
            "in-progress": "En curso",
            ready: "Lista",
            blocked: "Bloqueada",
        },
    },
    steps: {
        fill: "Rellenar",
        arrows: "Flechas",
        definitions: "Definiciones",
        check: "Verificar",
        export: "Exportar",
    },
    nav: {
        main: "Principal",
        more: "Más enlaces",
        grids: "Cuadrículas",
        styles: "Estilos",
        solutions: "Soluciones",
        words: "Palabras",
        about: "Acerca de",
        fonts: "Fuentes",
        book: "Libro",
        books: "Libros",
        changelog: "Registro de cambios",
    },
    buttons: {
        select: "Seleccionar",
        changeLanguage: "Cambiar idioma",
        delete: "Borrar",
        create: "Crear",
        yes: "Sí",
        no: "No",
        exit: "Cerrar sesión",
        login: "Iniciar sesión",
        newGrid: "Nueva cuadrícula",
        newBook: "Nuevo libro",
        createFirstGrid: "Crear mi primera cuadrícula",
        newStyle: "Nuevo estilo",
        reset: "Restablecer",
        zoom: "Zoom",
        print: "Imprimir",
        exportsvg: "Exportar SVG",
        support: "Support MotsFlex",
        cancel: "Cancelar",
        ok: "Ok",
        download: "Descargar",
        uploadGrids: "Subir cuadrículas",
        uploadWords: "Subir palabras",
        dragdrop: "Arrastrar ficheros aquí (o hacer clic)",
        here: "aquí",
        importGrid: "Importar cuadrícula (JSON)",
    },
    titles: {
        newFont: "Nueva fuente",
    },
    suggestions: {
        results: "Resultados",
    },
    errors: {
        'no-horizontal-arrow': 'No hay flecha horizontal',
        'no-vertical-arrow': 'No hay flecha vertical',
        'incomplete-word': 'Palabra incompleta',
        'no-definition': 'No hay definición',
        invalidJson: 'JSON inválido',
        importFailed: 'Error al importar',
    },
    forms: {
        jsonContent: "Contenido JSON",
        jsonPlaceholder: "Pega aquí el JSON de tu cuadrícula...",
        title: "Título",
        options: "Opciones",
        default: 'Por defecto',
        solutions: "Soluciones",
        gridSize: "Tamaño de la cuadrícula",
        comment: "Comentario",
        rows: "Filas",
        cols: "Columnas",
        name: "Nombre",
        cellSize: "Tamaño de las celdas",
        borderSize: "Tamaño de las líneas",
        borderColor: "Color de las líneas",
        outerBorders: "Bordes exteriores",
        borders: "Bordes internos",
        texts: "Textos",
        highlight: "Resaltado",
        splits: "Divisiones",
        spaces: 'Espacios',
        fills: "Rellenos",
        outBorderSize: "Tamaño de los bordes",
        outBorderColor: "Color de los bordes",
        spaceWidth: "Tamaño de los espacios",
        definitions: "Definiciones",
        arrows: "Flechas",
        size: "Tamaño",
        color: "Color",
        backgroundColor: "Color de fondo",
        format: "Formato",
        width: "Ancho",
        height: "Altura",
        margins: "Márgenes",
        margin: "Márgen",
        align: 'Alineación',
        pagination: "Paginación",
        left: "Izquierda",
        center: 'Centro',
        startIndex: 'Índice de la primera página',
        top: "Arriba",
        right: "Derecha",
        bottom: "Abajo",
        solutionsGrid: "Cuadrícula de soluciones",
        gridNum: "Índice de la cuadrícula",
        wordIndex: "Índice",
        font: "Fuente",
        add: "Añadir",
        addWord: "Añadir palabra",
        ban: "Prohibir",
        bannedwords: "Palabras prohibidas",
        banword: "Prohibir palabra",
        delete: "Borrar",
        deleteWord: "Borrar palabra",
        myWords: "Mis palabras",
        grid: "Cuadrícula",
        wordLength: "Longitud de las palabras",
        randomize: "Randomizar",
        fontFamily: "Fuente",
        fontWeight: "Peso",
        offset: "Desplazamiento",
        styles: 'Estilos',
        solutionStyles: "Estilos de la solución",
        lineSpacing: "Espaciado de línea",
        baselineShift: 'Desplazamiento',
        alignmentBaseline: 'Alineación',
        copy: "Copiar",
        reuse: "Reutilizar",
        move: "Mover",
        mode: 'Modo',
        target: "Objetivo Cuadrícula",
        addWords: 'Añadir palabras',
        orientation: "Orientación",
        portrait: "Vertical",
        landscape: "Horizontal",
    },
    tooltips: {
        incomplete: "esta incompleto",
        nodef: "no tiene definición",
        noarrow: "no tiene flecha",
        toomanyarrows: "tiene demasiadas flechas",
        add: "Añadir {word} al diccionario",
        loading: "Cargando...",
        mode: "Modo del editor (Libre / Verificación / Probabilidad)",
        direction: "Dirección de escritura",
        autoLayout: "Ajustar automáticamente el texto de la definición",
        autoLayoutNew: "¡Nuevo! Ajuste automático del texto de la definición — pruébalo",
        method: "Modo de sugerencia",
        ordering: "Orden de las sugerencias",
        reset: "Restablecer flechas",
        zoomIn: "Acercar",
        zoomOut: "Alejar",
        gridSettings: "Ajustes de la cuadrícula",
        help: "Atajos de teclado",
        cellSize: "Tamaño de cada celda al imprimir",
        borderSize: "Grosor de los bordes de las celdas",
        outBorderSize: "Grosor del borde exterior",
        spaceWidth: "Ancho del espacio entre palabras",
    },
    shortcuts: {
        title: "Atajos de teclado",
        moveAround: "Moverse por la cuadrícula",
        setDirection: "Cambiar la dirección de escritura",
        toggleDefinition: "Convertir una celda en definición",
        exitDefinition: "Salir de una definición",
        horizontalSplit: "Añadir un espacio horizontal",
        verticalSplit: "Añadir un espacio vertical",
        switchMethod: "Cambiar el modo de sugerencia",
        cycleOrdering: "Cambiar el orden de las sugerencias",
    },
    empty: {
        title: "Aún no hay nada aquí",
        hint: "Haz clic en Crear para empezar, o importa cuadrículas existentes.",
    },
    collab: {
        present: "Colaboradores presentes",
        connected: "Conectado",
        connecting: "Conectando…",
        disconnected: "Desconectado",
    },
    modals: {
        bookTitle: "Libro",
        copyTitle: "Copiar cuadrículas",
        style: "Ajustes del Estilo",
    },
    alert: {
        wrongpassword: "Contraseña incorrecta",
        passwordsdontmatch: "Las contraseñas no coinciden",
        passwordtooshort: "La contraseña es demasiado corta. Mínimo 6 caracteres",
        noGrid: "No tienes ninguna cuadrícula, por favor crea una antes de modificar los estilos.",
        registerfailed: "Error al registrarse.",
        captcharequired: "Completa el captcha.",
        serverUnreachable: "No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.",
        tooManyAttempts: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
        resettokeninvalid: "Este enlace de restablecimiento no es válido o ha caducado.",
        passwordresetsuccess: "Tu contraseña ha sido restablecida. Por favor, inicia sesión.",
    },
    login: {
        title: "Iniciar sesión",
        email: "Correo electrónico",
        password: "Contraseña",
        wrongPassword: "Contraseña o Correo incorrecta",
        login: "Iniciar sesión",
        register: "Registrarse",
        forgotPassword: "¿Olvidaste tu contraseña?",
        sendResetLink: "Enviar enlace de restablecimiento",
        localMode: "Seguir sin autenticar",
        githubLogin: "Iniciar sesión con GitHub",
    },
    account: {
        savedLocally: "Guardado en este dispositivo",
        synced: "Sincronizado con la nube",
        syncCta: "Crea una cuenta para acceder a tus cuadrículas desde cualquier dispositivo",
    },
    register: {
        title: "Registrarse",
        pseudo: "Nombre de usuario",
        pseudoPlaceholder: "Elige un nombre de usuario",
        email: "Correo electrónico",
        password: "Contraseña",
        passwordConfirm: "Confirmar contraseña",
        send: "Enviar",
        cancel: "Cancelar",
    },
    sentemail: {
        title: "Correo enviado",
        message: "Se ha enviado un correo a {email} con las instrucciones para restablecer la contraseña",
        redirect: "Redirigiendo a la página de inicio de sesión...",
    },
    passwordreset: {
        title: "Restablecer contraseña",
        submit: "Restablecer contraseña",
        invalidToken: "Este enlace de restablecimiento no es válido o ha caducado.",
        success: "Contraseña restablecida, redirigiendo al inicio de sesión...",
    },
    logout: {
        wating: "Esperando a que el servidor se desconecte...",
        success: "Desconexión correcta",
    },
    modes: {
        normal: "Libre",
        check: "Verification",
        heatmap: "Probabilidad",
        normalDesc: "Edición libre",
        checkDesc: "Resaltar errores en la cuadrícula",
        heatmapDesc: "Mapa de probabilidad de palabras",
        theme: "Tema",
        themeDesc: "Rellenar por tema",
        suggestedCheck: "Cuadrícula completa — cambia al modo Verificación",
    },
    theme: {
        placeholder: "ej. animales salvajes",
        autocomplete: "Autocompletar",
        noResults: "Ninguna palabra del tema encaja en la cuadrícula.",
        finish: "Terminar cuadrícula",
        deadEnd: "No se pudo terminar: callejón sin salida.",
        heatHint: "Las celdas más cálidas están más restringidas — complétalas primero.",
        possibilities: "Opciones restantes tras esta palabra (más es mejor)",
        deadEndWord: "Esta palabra lleva a un callejón sin salida.",
        checking: "Comprobando que la cuadrícula aún se puede completar…",
        placeDeadEnd: "Esta palabra no se puede completar.",
        step: "Paso",
        deepen: "Profundizar",
        recommended: "Casilla recomendada:",
        regenerate: "Regenerar",
        skip: "Saltar",
        lock: "Bloquear",
        noMoreSlots: "No quedan casillas por rellenar.",
        themeExhausted: "Ninguna palabra del tema encaja ya — cambia a Profundizar para terminar.",
        completeRest: "Completar el resto",
        findBetter: "Buscar mejor",
        accept: "Aceptar",
        acceptOne: "Aceptar uno",
        undo: "Deshacer",
        searchHarder: "Buscar más",
        depth: "profundidad",
        solutionsFound: "soluciones",
        bestQuality: "mejor calidad",
    },
    help: {
        copygrid: "Copiar la cuadrícula en otra cuadrícula",
        movegrid: "Mover la cuadrícula en otro libro",
        reusegrid: "Reutilizar la cuadrícula en otro libro (editar en un libro editará en el otro)",
    },
    groups: {
        title: "Grupos",
        create: "Nuevo grupo",
        createTitle: "Crear un grupo",
        editTitle: "Editar grupo",
        name: "Nombre",
        description: "Descripción",
        members: "miembros",
        membersTitle: "Miembros",
        addMember: "Añadir un miembro",
        memberEmailPlaceholder: "miembro{'@'}ejemplo.com",
        add: "Añadir",
        removeMember: "Eliminar",
        edit: "Editar",
        delete: "Eliminar",
        leave: "Salir",
        empty: "Todavía no perteneces a ningún grupo.",
        deleteTitle: "Eliminar grupo",
        deleteConfirm: "¿Eliminar el grupo \"{name}\"? Esta acción no se puede deshacer.",
        leaveTitle: "Salir del grupo",
        leaveConfirm: "¿Salir del grupo \"{name}\"?",
        filterMine: "Mis {resource}",
        share: "Compartir con grupo",
        notShared: "No compartido",
        sharedWith: "Compartido con",
        readOnly: "Solo lectura",
        roles: {
            owner: "Propietario",
            admin: "Admin",
            member: "Miembro",
        },
    },
    profile: {
        title: "Perfil",
        email: "Correo electrónico",
        pseudo: "Nombre de usuario",
        pseudoPlaceholder: "Tu nombre de usuario",
        savePseudo: "Guardar nombre de usuario",
        changePassword: "Cambiar contraseña",
        currentPassword: "Contraseña actual",
        newPassword: "Nueva contraseña",
        confirmPassword: "Confirmar contraseña",
        updatePassword: "Actualizar contraseña",
        billingDetails: "Datos de facturación",
        billingName: "Nombre",
        billingEmail: "Correo electrónico",
        billingAddress: "Dirección",
        billingCity: "Ciudad",
        billingZip: "Código postal",
        save: "Guardar",
    },
    home: {
        nav: {
            welcome: "Bienvenido",
            wcid: "¿Qué puede hacer?",
            gridfilling: "Cuadrículas Llenando ",
            definitionediting: "Edición  de Definiciones",
            checkmode: "Modo de Verificación",
            printing: "Impresión",
            styling: "Estilos",
            howtouse: "¿Cómo usar?",
            account: "¿Necesita una cuenta?",
            grideditor: "¿Como usar el editor?",
            resize: "¿Como cambiar el tamaño de la cuadrícula?",
            customwords: "¿Como añadir palabras personalizadas?",
            suggestions: "¿Como usar las sugerencias?",
            heatmap: "¿Que es el modo de probabilidad?",
            languages: "Idiomas",
            langsupport: "¿Qual idiomas son disponibles ?",
            langswitch: "¿Como cambiar el idioma?",
            about: "Acerca de",
            why: "¿Por qué MotsFlex?",
            who: "¿Quién está detrás de MotsFlex?",
            contribute: "¿Cómo contribuir?",
            support: "¿Cómo apoyar el proyecto?",
        },
        welcome: {
            title: 'Bienvenido a MotsFlex!',
            p: 'MotsFlex es una herramienta de código abierto para ayudarte a crear e imprimir crucigramas',
        },
        wcid: `MotsFlex es una herramienta de creación de crucigramas. 
        Te ayuda a llenar la cuadrícula con palabras y luego exportarla como un archivo PDF.
        Incluso puede generar índices de palabras y páginas de soluciones para usted.`,
        gridfilling: `MotsFlex  tiene un potente motor de sugerencias, que te ayuda a llenar
        la cuadrícula sin esfuerzo. Cada vez que modifique la cuadrícula, intenta
        encontrar las palabras que mejor se adapten a la cuadrícula y las propone
        a usted. Puede agregar sus propias palabras personalizadas al motor de generación.`,
        definitionediting: `MotsFlex le permite editar su definición y colocar flechas para ella`,
        checkmode: `Una vez que esté en modo de verificación, MotsFlex buscará errores en su
        cuadrícula: palabras incompletas o desconocidas, palabras sin definición,
        etc.`,
        styling: `Puede personalizar el estilo de su crucigrama, cambiando los colores,
        fuentes, ancho de línea, etc. ¡Casi todo!`,
        printing: `MotsFlex le permite imprimir sus cuadrículas como SVG o PDF. También
        genera una página de solución para usted, con las cuadrículas y el índice
        de palabras. Puede definir estilos para la página de solución, cambiar
        el diseño de las cuadrículas, cambiar la fuente del índice de palabras, etc.`,
        howtouse: `En esta sección encontrarás todo lo que necesitas para entender cómo
        funciona MotsFlex y cómo usarlo.`,
        account: `No, no necesitas una cuenta para usar MotsFlex. Puedes simplemente hacer
        clic en <em>continuar sin cuenta</em> y comenzar a usarlo. La única
        diferencia cuando creas una cuenta es que tus cuadrículas se guardan
        en el servidor, por lo que puedes acceder a ellas desde cualquier dispositivo.`,
        grideditor: {
            p: `El editor es la parte principal de MotsFlex. Tiene muchas funciones y
            atajos, que se enumeran a continuación.`,
            list: `<li>
            <b>Cambiar una celda a definición:</b> Presione
            <kbd class="kbc-button">Esc</kbd>. Presione nuevamente para volver
            a convertirlo en una celda normal.
            </li>
            <li>
            <b>Dividir una celda de definición:</b> Salta una línea, verás un
            segundo botón para establecer flechas. No verás la división mientras
            estés enfocado en la celda de definición.
            </li>
            <li>
            <b>Moverse por la cuadrícula:</b> Presione
            <kbd class="kbc-button">&uarr;</kbd>
            <kbd class="kbc-button">&larr;</kbd>
            <kbd class="kbc-button">&rarr;</kbd>
            <kbd class="kbc-button">&darr;</kbd>
            Cuando esté en una celda de definición, también puede presionar
            <kbd class="kbc-button">Ctrl</kbd> +<kbd class="kbc-button">&#9166;</kbd>
            para pasar a la siguiente celda.
            </li>
            <li>
            <b>Agregar un espacio en una palabra:</b> Presione
            <kbd class="kbc-button">&#124;</kbd> para espacio vertical, o
            <kbd class="kbc-button">&#95;</kbd> para espacio horizontal.
            </li>
            <li>
            <b>Cambiar entre los modos de sugerencia:</b> Presione
            <kbd class="kbc-button">Espacio</kbd>.
            </li>
            <li>
            <b>Cambiar entre los modos de ordenación:</b> Presione
            <kbd class="kbc-button">&gt;</kbd> o
            <kbd class="kbc-button">&lt;</kbd> .
            </li> `
        },
        resize: {
            p: `Cambiar el tamaño de la cuadrícula puede significar muchas cosas, aquí están
            todas las respuestas a este tema.`,
            list: `<li>
            <b>Agregar / eliminar líneas y columnas:</b> Cuando esté en el editor,
            haga clic en <b class="icontext">&#9881;</b> en el panel izquierdo.
            </li>
            <li>
            <b>Hacer las celdas más grandes / más pequeñas:</b> En el Editor, puede
            hacer zoom con los botones
            <em class="icontext"> + </em> / <em class="icontext"> - </em>
            en la parte inferior derecha de la pantalla.
            </li>
            <li>
            <b>Hacer las celdas más grandes / más pequeñas al imprimir:</b> Necesitará
            ir a la página Estilos y cambiar la propiedad <em>Tamaño de celda</em>.
            </li>`
        },
        customwords: `Solo tienes que ir a la página <em>Palabras</em> y agregar tus palabras. Puedes
        también eliminarlos desde allí. No puedes modificar el diccionario base.
        Es posible que deba actualizar la página para obtener esas palabras en sus sugerencias.`,
        suggestions: {
            one: "Hay dos modos de sugerencia:",
            two: "y",
            three: `
            El primero sugerirá palabras que se ajusten a la cuadrícula e intentará no bloquearlo
            en los siguientes pasos. En este modo, puede ordenar las palabras por
            <em>puntuación</em>: las primeras palabras de la lista tendrán menos probabilidades de
            bloquearte. El segundo modo solo sugiere palabras que se ajusten a la
            cuadrícula.
            `
        },
        heatmap: `
        Cada vez que cambias algo en la cuadrícula, el mapa de calor se regenera
        al mismo tiempo que las sugerencias para el modo Hammer. Puede tomar un tiempo cuando
        la cuadrícula está vacía, porque hay muchas posibilidades, pero a medida que
        estás llenando la cuadrícula se vuelve súper rápido.<br />
        El mapa de calor es una representación de la cantidad de palabras que pueden
        caber en cada celda. Cuanto más azul sea la celda, más palabras pueden
        caber en él, cuanto más roja sea la celda, menos palabras pueden caber en él.
        Es aconsejable llenar primero las celdas más rojas.
        `,
        languages: `
        Por ahora, MotsFlex solo admite Français, Español e Inglés. Si
        desea agregar un nuevo idioma, abra un problema en
        <a href="https://github.com/Leo-Nicolle/mots-fleches/issues"
          >aquí</a>.`,
        langswitch: {
            one: `Simplemente haga clic en el`,
            two: `icono en la parte superior derecha de la pantalla y seleccione el idioma que desee.`
        },
        about: `Mots flex es un proyecto de código abierto (licencia MIT). Puedes encontrar
        el código <a href="https://github.com/Leo-Nicolle/mots-fleches"> aquí </a>.`,
        why: `
        Todo comenzó con una amiga que quería crear crucigramas. Cuando la vi haciendo eso
        a mano, comencé a buscar en Internet una herramienta para generar crucigramas. Me sorprendió ver que
        solo había soluciones de pago, o pequeñas herramientas gratuitas que crearían crucigramas dispersos o sin
        funciones de impresión, etc. Bueno, claramente faltaban herramientas en ese campo.
        Así que comencé a crear MotsFlex, como un motor de sugerencias al principio. Unos meses después,
        Me lastimé haciendo carpintería. Estuve atrapado en casa con una mano enyesada, y necesitaba
        hacer algo. Durante tres semanas agregué más funciones y lo publiqué en línea.
        Desde entonces, mi mano ha vuelto a la vida y continúo manteniendo y haciendo evolucionar MotsFlex.
        `,
        who: `Por ahora solo estoy yo. Pero si quieres contribuir, ¡eres más que bienvenido!`,
        contribute: `
        Puedes contribuir de muchas maneras:
        <ul>
            <li>
            <b>Código:</b> Puede encontrar el código
            <a href="https://github.com/Leo-Nicolle/mots-fleches">aquí</a>. Siga las instrucciones en el <em>README</em>
            para instalar el proyecto localmente. Luego puede abrir una solicitud de extracción con sus cambios.
            </li>
            <li>
            <b>Informar un error:</b> Puede abrir un problema <a href="https://github.com/Leo-Nicolle/mots-fleches/issues">
            aquí</a>.
            </li>
        </ul>`,
        support: `
        MotFlex es gratuito por ahora, y el modo local seguirá siendo gratuito, pero las cuentas en línea podrían
        terminan costándome dinero. Alojo las cuadrículas en <a href="https://supabase.com/">Supabase</a>,
        por ahora MotsFlex está en el nivel gratuito, pero si aumenta el número de usuarios, tendré que pagar
        para ello. Entonces, si quieres apoyar a MotsFlex, puedes: 
        <a href="https://www.buymeacoffee.com/nicolleleo">Comprame una cerveza</a>. 
        ¡La beberé por tu salud!
        `
    },
};