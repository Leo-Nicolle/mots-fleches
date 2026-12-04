// import enLocale from "element-plus/lib/locale/lang/en"

export const lang = {
    editor: {
        help: "Aide",
        steps: "Étapes de la grille",
        legend: "Mots possibles par case",
        heat: {
            high: "200 mots et plus",
            mid: "50 à 200",
            low: "moins de 50",
            none: "aucun",
        },
        count: {
            letters: "{done} / {total} lettres",
            arrows: "{done} / {total} flèches",
            definitions: "{done} / {total} écrites",
            points: "{n} point | {n} points",
            ok: "rien à régler",
        },
        impossible: "{n} mot impossible | {n} mots impossibles",
        saved: "enregistré",
        userAt: "{name} est en {cell}",
    },
    fill: {
        eyebrow: "Étape 1 · {done} / {total} lettres",
        modeLabel: "Mode de remplissage",
        byHand: "À la main",
        byTheme: "Par thème",
        emptyTitle: "Grille vide",
        emptyText: "Les {n} cases sont libres. Cliquez une case, ou partez d’une de ces trois portes.",
        startTheme: "Partir d’un thème",
        startThemeDesc: "Donnez quelques mots, le solveur désigne les cases où ils tiennent.",
        startLongest: "Commencer par la {slot}",
        startLongestDesc: "Le mot le plus long : {n} lettres, il fixe le plus de croisements.",
        fillAll: "Remplir toute la grille",
        fillAllDesc: "Le solveur propose une grille complète ; vous la validez.",
        definitionCell: "Case {cell} : case définition",
        definitionCellHint: "Ses flèches et son texte se règlent aux étapes suivantes.",
        pickCell: "Cliquez une case de la grille pour voir les mots qui y tiennent.",
        currentWord: "Mot en cours",
        horizontal: "horizontal",
        vertical: "vertical",
        letters: "{n} lettres",
        imposedBy: "{letter} imposé par",
        options: "Options de recherche",
        crossings: "Tenir compte des croisements",
        order: "Ordre",
        orderings: {
            best: "meilleurs",
            alpha: "A → Z",
            "inverse-alpha": "Z → A",
            random: "hasard",
        },
        candidates: "Mots possibles",
        possibleWords: "{n} mot possible | {n} mots possibles",
        hoverPreview: "survol = aperçu sur la grille",
        searching: "Recherche…",
        noCandidates: "Aucun mot ne tient ici.",
        seeMore: "Voir {n} de plus",
        completeRest: "Compléter le reste",
        column: "colonne {n}",
        row: "ligne {n}",
        playableHint: "Sous chaque case : lettres encore jouables.",
        noLetter: "Plus aucune lettre ne passe en case {n}",
        imposes: "impose {letter}",
        noWordFits: "Aucun mot de {n} lettres ne tient.",
        waysOut: "Trois issues",
        letSolver: "Laisser le solveur reprendre",
        letSolverDesc: "Il cherche une grille complète en partant de l’état actuel.",
        changeWord: "Changer un mot moi-même",
        changeWordDesc: "Rouvre {word} avec ses mots possibles.",
        putDefinition: "Poser une définition en {cell}",
        putDefinitionDesc: "La case bloquée devient une case définition et coupe le mot en deux.",
    },
    arrows: {
        eyebrow: "Étape 2 · {done} / {total} flèches",
        cell: "Case {cell}",
        clues: "{n} définition(s)",
        right: "Sortie droite",
        bottom: "Sortie basse",
        none: "aucune",
        set: "posée",
        straight: "Tout droit",
        bent: "Coudée",
        noneOption: "Aucune",
        nowhere: "Aucun mot ne commence de ce côté",
        feeds: "alimente {slot}, {n} lettres",
        noExit: "Aucun mot ne peut partir de ce côté.",
        pickDefinition: "Cliquez une case définition pour régler ses flèches.",
        missing: "{n} mot sans flèche | {n} mots sans flèche",
        proposeHint: "{n} flèche n’a qu’une place possible. | {n} flèches n’ont qu’une place possible.",
        noProposal: "Placez-les à la main : plusieurs cases peuvent les porter.",
        propose: "Proposer la flèche | Proposer les {n} flèches",
        extra: "{n} mot reçoit plusieurs flèches | {n} mots reçoivent plusieurs flèches",
        next: "Passer aux définitions",
    },
    definitions: {
        eyebrow: "Étape 3 · {done} / {total} écrites",
        previous: "Définition précédente",
        next: "Définition suivante",
        counter: "Définition {i} / {n}",
        textOf: "Texte de la définition de {word}",
        chars: "{n} car.",
        lines: "{n} ligne | {n} lignes",
        split: "Séparer",
        suggestions: "Suggestions du dictionnaire",
        pick: "Choisissez une définition dans la liste.",
        noClue: "Posez d’abord des flèches : chaque flèche appelle une définition.",
        all: "Toutes les définitions",
        toWrite: "{n} à écrire | {n} à écrire",
        empty: "à écrire",
    },
    check: {
        eyebrow: "Étape 4 · {n} point à régler | Étape 4 · {n} points à régler",
        allGood: "Étape 4 · tout est réglé",
        running: "Vérification…",
        nothing: "Rien à signaler : la grille est complète et cohérente.",
        impossible: "{slot} impossible",
        blocking: "bloquant",
        problems: {
            unknown: "{n} mot inconnu | {n} mots inconnus",
            noarrow: "{n} mot sans flèche | {n} mots sans flèche",
            "too-many-arrows": "{n} mot avec plusieurs flèches | {n} mots avec plusieurs flèches",
            nodef: "{n} définition vide | {n} définitions vides",
            incomplete: "{n} mot incomplet | {n} mots incomplets",
        },
        unknownTitle: "Ajouter au dictionnaire",
        unknownHint: "Un mot ajouté n’est plus signalé comme inconnu.",
        exportAnyway: "L’export reste possible avec des points non réglés.",
        exportAnywayBtn: "Exporter quand même",
        legend: {
            unknown: "inconnu",
            incomplete: "incomplet",
            noarrow: "sans flèche",
            nodef: "sans définition",
        },
    },
    export: {
        eyebrow: "Étape 5",
        unresolved: "{n} point n’est pas réglé | {n} points ne sont pas réglés",
        unresolvedHint: "Vous pouvez exporter quand même.",
        review: "Revoir les points",
        content: "Contenu",
        emptyGrid: "Grille vide",
        solutions: "Solutions",
        advanced: "Options avancées",
        format: "Format",
        formatFromStyle: "Le format vient du style d’impression.",
        editStyle: "Modifier le style",
        printHint: "Imprimer ouvre la grille, les solutions et l’index ; choisissez « Enregistrer en PDF » dans la fenêtre d’impression.",
    },
    list: {
        myGrids: "Mes grilles",
        subtitle: "Chaque grille rouvre à l’étape où elle s’est arrêtée.",
        booksSubtitle: "Rassemblez vos grilles pour les exporter ensemble.",
        stylesSubtitle: "Les styles d’impression de vos grilles et de leurs solutions.",
        filter: "Filtrer",
        filters: {
            all: "Toutes",
            "in-progress": "En cours",
            ready: "Prêtes",
            blocked: "Bloquées",
        },
        status: {
            "in-progress": "En cours",
            ready: "Prête",
            blocked: "Bloquée",
        },
    },
    steps: {
        fill: "Remplir",
        arrows: "Flèches",
        definitions: "Définitions",
        check: "Vérifier",
        export: "Exporter",
    },
    nav: {
        main: "Principal",
        more: "Plus de liens",
        grids: "Grilles",
        styles: "Styles",
        solutions: "Solutions",
        words: "Mots",
        about: "A propos",
        fonts: "Polices",
        book: "Livre",
        books: "Livres",
        changelog: "Changelog",
    },
    buttons: {
        select: "Sélectionner",
        changeLanguage: "Traduire",
        delete: "Supprimer",
        create: "Créer",
        yes: "Oui",
        no: "Non",
        exit: "Se déconnecter",
        login: "Se connecter",
        newGrid: "Nouvelle grille",
        newBook: "Nouveau livre",
        createFirstGrid: "Créer ma première grille",
        newStyle: "Nouveau style",
        reset: "Réinitialiser",
        zoom: "Zoom",
        print: "Imprimer",
        exportsvg: "Export SVG",
        support: "Support MotsFlex",
        cancel: "Annuler",
        ok: "Ok",
        download: "Télécharger",
        uploadGrids: "Upload grilles",
        uploadWords: "Upload mots",
        dragdrop: "Drag & Drop vos fichiers ici (ou clickez)",
        here: "ici",
        importGrid: "Importer une grille (JSON)",
    },
    suggestions: {
        results: "Résultats",
    },
    errors: {
        'no-horizontal-arrow': 'Pas de flèche horizontale',
        'no-vertical-arrow': 'Pas de flèche verticale ',
        'incomplete-word': 'Mot incomplet',
        'no-definition': 'Pas de définition',
        invalidJson: 'JSON invalide',
        importFailed: 'Échec de l\'importation',
    },
    titles: {
        newFont: "Nouvelle police",
    },
    forms: {
        jsonContent: "Contenu JSON",
        jsonPlaceholder: "Collez votre JSON de grille ici...",
        title: "Titre",
        options: "Options",
        default: 'Défaut',
        solutions: "Solutions",
        gridSize: "Taille de la grille",
        comment: "Commentaire",
        rows: "Lignes",
        cols: "Colonnes",
        name: "Nom",
        cellSize: "Taille des cellules",
        borderSize: "Taille des lignes",
        borderColor: "Couleur des lignes",
        outerBorders: "Bordures extérieures",
        borders: "Bordures intérieures",
        texts: "Textes",
        highlight: "Surlignage",
        splits: "Séparations",
        spaces: 'Espaces',
        fills: "Remplissages",
        outBorderSize: "Taille des bordures",
        outBorderColor: "Couleur des bordures",
        spaceWidth: "Taille des espaces",
        definitions: "Définitions",
        arrows: "Flèches",
        size: "Taille",
        color: "Couleur",
        backgroundColor: "Couleur de fond",
        format: "Format",
        width: "Largeur",
        height: "Hauteur",
        margins: "Marges",
        margin: "Marge",
        align: 'Alignement',
        pagination: "Pagination",
        left: "Gauche",
        center: 'Centre',
        startIndex: 'Index première page',
        top: "Haut",
        right: "Droite",
        bottom: "Bas",
        solutionsGrid: "Grille des solutions",
        gridNum: "Numéros de grille",
        wordIndex: "Index",
        font: "Police",
        add: "Ajouter",
        ban: "Bannir",
        bannedwords: "Mots bannis",
        banword: "Bannir un mot",
        addWord: "Ajouter un mot",
        delete: "Supprimer",
        deleteWord: "Supprimer un mot",
        myWords: "Mes mots",
        grid: "Grille",
        wordLength: "Longueur des mots",
        randomize: "Regénérer",
        fontFamily: "Police",
        fontWeight: "Epaisseur",
        offset: "Décalage",
        styles: "Styles",
        solutionStyles: "Styles des solutions",
        line: 'Ligne',
        lineSpacing: "Interlignage",
        baselineShift: 'Décalage',
        alignmentBaseline: 'Alignement',
        copy: "Copier",
        reuse: 'Réutiliser',
        move: "Déplacer",
        mode: 'Mode',
        target: "Livre Cible",
        addWords: 'Ajouter des mots',
        orientation: "Orientation",
        portrait: "Portrait",
        landscape: "Paysage",
    },
    tooltips: {
        incomplete: "est incomplet",
        nodef: "n'a pas de définition",
        noarrow: "n'a pas de flèche",
        toomanyarrows: "a trop de flèches",
        add: "Ajouter {word} au dictionnaire",
        loading: "Chargement...",
        mode: "Mode de l'éditeur (Libre / Vérification / Probabilités)",
        direction: "Direction de saisie",
        autoLayout: "Retour à la ligne automatique",
        autoLayoutNew: "Nouveau ! Retour à la ligne automatique pour les définitions — essayez-le",
        method: "Mode de suggestion",
        ordering: "Ordre des suggestions",
        reset: "Réinitialiser les flèches",
        zoomIn: "Zoomer",
        zoomOut: "Dézoomer",
        gridSettings: "Paramètres de la grille",
        help: "Raccourcis clavier",
        cellSize: "Taille de chaque cellule à l'impression",
        borderSize: "Épaisseur des bordures des cellules",
        outBorderSize: "Épaisseur de la bordure extérieure",
        spaceWidth: "Largeur de l'espace entre les mots",
    },
    shortcuts: {
        title: "Raccourcis clavier",
        moveAround: "Se déplacer dans la grille",
        setDirection: "Changer la direction de saisie",
        toggleDefinition: "Transformer une cellule en définition",
        exitDefinition: "Sortir d'une définition",
        horizontalSplit: "Ajouter un espace horizontal",
        verticalSplit: "Ajouter un espace vertical",
        switchMethod: "Changer le mode de suggestion",
        cycleOrdering: "Changer l'ordre des suggestions",
    },
    empty: {
        title: "Rien ici pour l'instant",
        hint: "Cliquez sur Créer pour commencer, ou importez des grilles existantes.",
    },
    collab: {
        present: "Collaborateurs présents",
        connected: "Connecté",
        connecting: "Connexion…",
        disconnected: "Déconnecté",
    },
    modals: {
        exportTitle: "Export",
        copyTitle: "Copier les grilles",
        bookTitle: "Livre",
        style: "Paramètres du style",
    },
    alert: {
        wrongpassword: "Mot de passe ou email incorrect.",
        passwordsdontmatch: "Les mots de passe ne correspondent pas.",
        passwordtooshort: "Le mot de passe est trop court. Minimum 8 caractères.",
        noGrid: "Vous n'avez pas de grille, veuillez en créer une avant de modifier les styles.",
        registerfailed: "Échec de l'inscription.",
        captcharequired: "Veuillez compléter le captcha.",
        serverUnreachable: "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.",
        tooManyAttempts: "Trop de tentatives. Veuillez patienter quelques minutes puis réessayer.",
        resettokeninvalid: "Ce lien de réinitialisation est invalide ou a expiré.",
        passwordresetsuccess: "Votre mot de passe a été réinitialisé. Veuillez vous connecter.",
    },
    login: {
        title: "Connexion",
        email: "Email",
        password: "Mot de passe",
        forgotPassword: "Mot de passe oublié ?",
        sendResetLink: "Envoyer le lien de réinitialisation",
        login: "Connexion",
        register: "Inscription",
        localMode: "Continuer sans connexion",
        githubLogin: "Se connecter avec Github",
    },
    account: {
        savedLocally: "Sauvegardé sur cet appareil",
        synced: "Synchronisé avec le cloud",
        syncCta: "Créez un compte pour accéder à vos grilles depuis n'importe quel appareil",
    },
    register: {
        title: "Inscription",
        pseudo: "Pseudonyme",
        pseudoPlaceholder: "Choisissez un pseudonyme",
        email: "Email",
        password: "Mot de passe",
        confirmPassword: "Confirmer le mot de passe",
        send: "Envoyer",
        cancel: "Annuler",
    },
    sentemail: {
        title: "Email envoyé",
        message: "Un email vous a été envoyé à {email}. Veuillez cliquer sur le lien pour confirmer votre adresse email.",
        redirect: "Retour vers la page de connexion.",
    },
    passwordreset: {
        title: "Réinitialisation du mot de passe",
        submit: "Réinitialiser le mot de passe",
        invalidToken: "Ce lien de réinitialisation est invalide ou a expiré.",
        success: "Mot de passe réinitialisé, redirection vers la connexion...",
    },
    logout: {
        waiting: "Déconnexion en cours...",
        success: "Déconnexion réussie.",
    },
    modes: {
        normal: "Libre",
        check: "Verification",
        heatmap: "Probabilités",
        normalDesc: "Édition libre",
        checkDesc: "Mettre en évidence les erreurs",
        heatmapDesc: "Probabilités des mots",
        theme: "Thème",
        themeDesc: "Remplissage par thème",
        suggestedCheck: "Grille complète — passez en mode Vérification",
    },
    theme: {
        placeholder: "ex. animaux sauvages",
        autocomplete: "Autocompléter",
        noResults: "Aucun mot du thème ne correspond à la grille.",
        finish: "Terminer la grille",
        deadEnd: "Impossible de terminer : impasse.",
        heatHint: "Les cases les plus chaudes sont les plus contraintes — complétez-les d'abord.",
        possibilities: "Options restantes après ce mot (plus c'est élevé, mieux c'est)",
        deadEndWord: "Ce mot mène à une impasse.",
        checking: "Vérification que la grille peut encore être complétée…",
        placeDeadEnd: "Ce mot ne peut pas être complété.",
        step: "Étape",
        deepen: "Approfondir",
        recommended: "Case recommandée :",
        regenerate: "Régénérer",
        skip: "Passer",
        lock: "Verrouiller",
        noMoreSlots: "Plus aucune case à remplir.",
        themeExhausted: "Aucun mot du thème ne rentre plus — passez en mode Approfondir pour terminer.",
        completeRest: "Terminer le reste",
        findBetter: "Trouver mieux",
        accept: "Accepter",
        acceptOne: "Accepter un",
        undo: "Annuler",
        searchHarder: "Chercher plus fort",
        depth: "profondeur",
        solutionsFound: "solutions",
        bestQuality: "meilleure qualité",
    },
    help: {
        copygrid: 'Duplique la grille dans un autre livre',
        movegrid: 'Déplace la grille dans un autre livre',
        reusegrid: 'Réutilise la grille dans un autre livre (modifier dans un livre modifie dans l\'autre)',
    },
    groups: {
        title: "Groupes",
        create: "Nouveau groupe",
        createTitle: "Créer un groupe",
        editTitle: "Modifier le groupe",
        name: "Nom",
        description: "Description",
        members: "membres",
        membersTitle: "Membres",
        addMember: "Ajouter un membre",
        memberEmailPlaceholder: "membre{'@'}exemple.com",
        add: "Ajouter",
        removeMember: "Retirer",
        edit: "Modifier",
        delete: "Supprimer",
        leave: "Quitter",
        empty: "Vous n'êtes dans aucun groupe pour l'instant.",
        deleteTitle: "Supprimer le groupe",
        deleteConfirm: "Supprimer le groupe « {name} » ? Cette action est irréversible.",
        leaveTitle: "Quitter le groupe",
        leaveConfirm: "Quitter le groupe « {name} » ?",
        filterMine: "Mes {resource}",
        share: "Partager avec un groupe",
        notShared: "Non partagé",
        sharedWith: "Partagé avec",
        readOnly: "Lecture seule",
        roles: {
            owner: "Propriétaire",
            admin: "Admin",
            member: "Membre",
        },
    },
    profile: {
        title: "Profil",
        email: "Email",
        pseudo: "Pseudonyme",
        pseudoPlaceholder: "Votre pseudonyme",
        savePseudo: "Enregistrer le pseudonyme",
        changePassword: "Changer le mot de passe",
        currentPassword: "Mot de passe actuel",
        newPassword: "Nouveau mot de passe",
        confirmPassword: "Confirmer le mot de passe",
        updatePassword: "Mettre à jour le mot de passe",
        billingDetails: "Informations de facturation",
        billingName: "Nom",
        billingEmail: "Email",
        billingAddress: "Adresse",
        billingCity: "Ville",
        billingZip: "Code postal",
        save: "Enregistrer",
    },
    home: {
        nav: {
            welcome: "Bienvenue",
            wcid: "A quoi ça sert ?",
            gridfilling: "Remplissage de grille",
            definitionediting: "Edition de définitions",
            checkmode: "Mode vérification",
            styling: "Styles",
            printing: "Impression",
            howtouse: "Manuel d'utilisation",
            account: "Ai-je besoin d'un compte ?",
            grideditor: "Comment utiliser l'éditeur ?",
            resize: "Comment changer la taille de la grille ?",
            customwords: "Comment ajouter mes propres mots ?",
            suggestions: "Comment fonctionnent les suggestions ?",
            heatmap: "Qu'est ce que mode Probabilités ?",
            languages: "Langues",
            langsupport: "Quelles langues sont supportées ?",
            langswitch: "Comment changer la langue ?",
            about: "A propos",
            why: "Pourquoi MotsFlex ?",
            who: "Qui est derrière ?",
            contribute: "Comment contribuer ?",
            support: "Comment me soutenir ?",
        },
        welcome: {
            title: 'Bienvenue dans MotsFlex!',
            p: 'MotsFlex est un outil OpenSource pour générer des grilles de mots croisés.',
        },
        wcid: `MotsFlex est un outil de création de mots croisés.
        Il vous permet de remplir des grilles sans éfforts,
        et ensuite de les exporter en PDF. Il peut même générer l'index des mots
        et les solutions pour vous.`
        ,
        gridfilling: `MotsFlex possède un moteur de suggestions puissant:
        chaque fois que vous modifiez la grille, il essaye de trouver les mots
        qui ont le plus de chance de remplir la grille, et vous les propose. 
        Vous pouvez ajouter vos propres mots au dictionnaire pour que le moteur les prenne en compte.`,
        definitionediting: `MotsFlex vous permet d'éditer les définitions des mots et de placer des flèches.`,
        checkmode: `Lorsque vous êtes en mode vérification, MotsFlex va vous indiquer les erreurs dans votre grille:
        mots incomplets ou inconus du dictionnaire, mots sans définition, mots sans flèche, etc.`,
        styling: `Vous pouvez customiser le style de vos grilles,
        en changeant les couleurs, les polices, l'épaisseur des lignes, etc. 
        A peut près tout en fait!`,
        printing: `MotsFlex vous permet d'exporter vos grilles en SVG ou en PDF. 
        Il peut aussi générer une page de solution pour vous, avec les grilles et l'index des mots.
        Vous pouvez définir le style de la page de solution, changer la disposition des grilles,
        changer la police de l'index des mots, etc.`,
        howtouse: `Dans cette section vous trouverez tout ce dont vous avez besoin pour comprendre
        comment fonctionne MotsFlex et comment l'utiliser.`,
        account: `Non; ous n'avez pas besoin de créer un compte pour utiliser MotsFlex.
        Vous pouvez simplement cliquer sur <em>continuer sans compte</em> et commencer à l'utiliser.
        La seule différence lorsque vous créez un compte est que vos grilles sont sauvegardées sur le serveur,
        et vous pouvez y accéder depuis n'importe quel appareil.`,
        grideditor: {
            p: `L'éditeur est la partie principale de MotsFlex. Il possède de nombreuses fonctionnalités
            et raccourcis, qui sont listés ci-dessous.`,
            list:
                `<li>
                <b>Changer une cellule en définition:</b> Appuyez sur
                <kbd class="kbc-button">Esc</kbd>. Appuyez à nouveau pour revenir
                à une cellule normale.
              </li>
              <li>
                <b>Scinder une cellule de définition:</b> Sauter une ligne, vous
                verrez un second bouton pour placer les flèches. Vous ne verrez
                pas la scission tant que vous êtes dans la cellule de définition.
              </li>
              <li>
                <b>Naviguer dans la grille:</b> Appuyez sur
                <kbd class="kbc-button">&uarr;</kbd>
                <kbd class="kbc-button">&larr;</kbd>
                <kbd class="kbc-button">&rarr;</kbd>
                <kbd class="kbc-button">&darr;</kbd>
                Lorsque vous êtes dans une cellule de définition, vous pouvez aussi appuyer sur
                <kbd class="kbc-button">Ctrl</kbd> +<kbd class="kbc-button"
                  >Enter</kbd
                >
                pour passer à la cellule suivante.
              </li>
              <li>
                <b>Ajouter un espace dans un mot:</b> Appuyez sur
                <kbd class="kbc-button">&#124;</kbd> pour un espace vertical,
                <kbd class="kbc-button">&#95;</kbd> pour un espace horizontal.
              </li>
              <li>
                <b>Changer de mode de suggestion:</b> Appuyez sur
                <kbd class="kbc-button">Espace</kbd>.
              </li>
              <li>
                <b>Changer l'ordre des suggestions:</b> Appuyez sur
                <kbd class="kbc-button">&gt;</kbd> ou
                <kbd class="kbc-button">&lt;</kbd>.
              </li>
                `,
        },
        resize: {
            p: `Changer la taille de la grille peut vouloir dire beaucoup de choses,
            voici toutes les réponses à ce sujet.`,
            list: `<li>
                <b>Ajouter/Supprimer des lignes et des colonnes:</b> Lorsque vous êtes dans l'éditeur,
                cliquez sur <b class="icontext">&#9881;</b> dans le panneau de gauche.
                </li>
                <li>
                <b>Agrandir/Réduire les cellules:</b> Dans l'éditeur, vous pouvez
                zoomer/dézoomer avec les boutons
                <em class="icontext"> + </em>/<em class="icontext">
                    -
                </em>
                en bas à droite de l'écran.
                </li>
                <li>
                <b>Agrandir/Réduire les cellules lors de l'impression:</b> Vous devrez
                aller dans la page de style, et changer la propriété
                <em>Taille des cellules</em>.
                </li>`
        },
        customwords: `Pour ajouter vos propres mots, allez dans la page <em>Mots</em> et ajoutez vos mots.
        Vous pouvez aussi les supprimer de là. Vous ne pouvez pas modifier le dictionnaire de base.
        Vous devrez peut-être rafraîchir la page pour que vos mots apparaissent dans les suggestions.`,
        suggestions: {
            one: "Il y a deux modes de suggestion:",
            two: "et",
            three: `
                Le premier va vous suggérer des mots qui rentrent dans la grille et qui vont essayer de ne pas vous bloquer
                dans les prochaines étapes. Dans ce mode, vous pouvez trier les mots par
                <em>score</ em >: Les premiers mots de la liste seront moins susceptibles de
                vous bloquer. Le deuxième mode vous suggère simplement des mots qui rentrent dans la
                grille.
                `
        },
        heatmap: `
          Chaque fois que vous changez quelque chose dans la grille, la heatmap est
            régénérée en même temps que les suggestions pour le mode Marteau.
            Cela peut prendre un certain temps lorsque la grille est vide, car il y a
            beaucoup de possibilités, mais lorsque vous remplissez la grille, cela
            devient super rapide. <br />
            La heatmap est une représentation du nombre de mots qui peuvent
            rentrer dans chaque cellule. Plus la cellule est bleue, plus il y a de mots qui
            peuvent rentrer dedans, plus la cellule est rouge, moins il y a de mots qui
            peuvent rentrer dedans. Il est conseillé de remplir d'abord les cellules les plus rouges.
          `,
        languages: `
            Pour l'instant MotsFlex ne supporte que le Français, l'Espagnol et l'Anglais. Si
            vous voulez ajouter une nouvelle langue, merci d'ouvrir une issue sur
            <a href="https://github.com/Leo-Nicolle/mots-fleches/issues"
                >ici</a
            >.`,
        langswitch: {
            one: ` Il suffit de cliquer sur l'icône`,
            two: ` en haut à droite de l'écran et de sélectionner la langue que vous
            voulez.`
        },
        about: `Mots flex est un projet Open Source (licence MIT). Vous pouvez trouver le code
            <a href="https://github.com/Leo-Nicolle/mots-fleches"> ici</a>.`,
        why: `
        Tout a commencé avec une amie qui voulait créer des mots fléchés. Quand je l'ai vue le faire
        à la main, j'ai commencé à chercher sur internet un outil pour générer des mots fléchés. 
        J'ai été surpris de voir qu'il n'y avait que des solutions payantes, ou de petits outils gratuits 
        qui créaient des mots fléchés épars ou sans fonction d'impression, etc. Il y avait clairement un manque.
        J'ai donc commencé à créer MotsFlex, comme un moteur de suggestions au début. Quelques mois plus tard,
        je me suis blessé en bricolant. J'étais coincé à la maison avec une main dans le plâtre,
         et j'avais besoin de faire quelque chose. Pendant trois semaines, j'ai ajouté plus de fonctionnalités et 
         je l'ai publié en ligne. Depuis, ma main est revenue à la normale, 
         et je continue à maintenir et à faire évoluer MotsFlex.
        `,
        who: `Pour l'instant il n'y a que moi. Mais si vous voulez contribuer, vous êtes les bienvenus !`,
        contribute: `
        Vous pouvez contribuer de plusieurs façons :
        <ul>
          <li>
            <b>Coder :</b> Vous pouvez trouver le code
            <a href="https://github.com/Leo-Nicolle/mots-fleches">ici</a>. 
            Suivez les instructions dans le <em>README</em> pour installer le projet en local.
            Ensuite vous pouvez ouvrir une pull request avec vos modifications.
          </li>
          <li>
            <b>Signaler un bug :</b> Vous pouvez ouvrir une issue
            <a href="https://github.com/Leo-Nicolle/mots-fleches/issues"> ici </a>.
          </li>
        </ul>
    `,
        support: `
        MotsFlex est gratuit pour l'instant, et le mode local le restera, mais les comptes en ligne pourraient
        finir par me coûter de l'argent. J'héberge les grilles sur <a href="https://supabase.com/"> Supabase</a>,
        pour l'instant MotsFlex est sur le tier gratuit, mais si le nombre d'utilisateurs augmente, je devrai
        payer pour cela. Donc si vous voulez soutenir MotsFlex, vous pouvez : 
        <a href="https://www.buymeacoffee.com/nicolleleo">Me payer une bière</a>. 
        Je la boirai à votre santé !
        `
    }
};