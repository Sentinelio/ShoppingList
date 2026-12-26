// The words recipes are written with, per language, for src/lib/recipe.ts.
// Pure data. Written without accents (they are compared that way), except
// `cut`, which is matched against the text as it is.

export interface RecipeWords {
  /** Counted, and sold by: packs and pieces. */
  pack: string;
  x: string;
  /** Nobody buys by it: the amount is left out. */
  spoon: string;
  /** Between the amount and the name: "of". */
  link: string;
  /** Don't tell one product from another. */
  stop: string;
  or: string;
  and: string;
  /** From here on it isn't the name (regular expressions). */
  cut: string;
  /** How it is or gets prepared: the same product without them. */
  safe: string;
  /** Which kind: the product is found without them, and they are noted. */
  spec: string;
  /** Said besides a name of its own: "feta cheese". */
  kind: string;
  water: string;
}

export const METRIC: Record<string, [unit: "g" | "ml", times: number]> = {};
const metric = (unit: "g" | "ml", times: number, words: string) => { for (const w of words.split(" ")) METRIC[w] = [unit, times]; };
metric("g", 1, "g gr grs gram grams gramm gramos gramo gramas grama gramme grammes gramy gramow");
metric("g", 1000, "kg kilo kilos kilogram kilograms kilogramo kilogramos quilo quilos kilogramy kilogramow kilogramm");
metric("g", 10, "dag dkg deka");
metric("g", 28.35, "oz ounce ounces onza onzas");
metric("g", 453.6, "lb lbs pound pounds libra libras");
metric("g", 500, "pfund");
metric("ml", 1, "ml mililitros mililitro millilitres milliliters millilitre mililitrow mililitr");
metric("ml", 10, "cl");
metric("ml", 100, "dl");
metric("ml", 1000, "l litro litros litre litres liter liters litr litra litry litrow");

export const RECIPE_WORDS: Record<string, RecipeWords> = {
  es: {
    pack: "paquete paquetes sobre sobres bolsa bolsas caja cajas envase envases brik briks tarrina tarrinas",
    x: "unidad unidades ud uds lata latas bote botes tarro tarros pieza piezas botella botellas barra barras manojo manojos cabeza cabezas vaina vainas tableta tabletas pastilla pastillas cubo cubos",
    spoon: "cucharada cucharadas cucharadita cucharaditas cda cdas cdta cdtas cdita cditas cuchara cucharas pizca pizcas punado punados taza tazas vaso vasos vasito vasitos chorro chorrito chorritos chorreton diente dientes rama ramas ramita ramitas ramillete hoja hojas hojitas loncha lonchas rodaja rodajas rebanada rebanadas trozo trozos trocito tira tiras gota gotas medida medidas tablespoon tablespoons teaspoon teaspoons cup cups copa copita pellizco pellizcos ramillete ramilletes lamina laminas filamento filamentos hebra hebras",
    link: "de del d'",
    stop: "de del la el los las con en y un una unos unas al a",
    or: "o u ó",
    and: "y e",
    cut: "al gusto|a gusto|para |opcional|cantidad necesaria|c/s|cortad|picad|en trozo|en daditos|en dados|en cubo|en rodaja|en tira|en juliana|en l[aá]mina|sin piel|sin pepita|sin hueso|a temperatura|reci[eé]n |bien |muy |ya |aprox|m[aá]s |tipo |previamente |ligeramente |finamente ",
    safe: "fresco fresca frescos frescas picado picada picados picadas molido molida molidos molidas rallado rallada cortado cortada pelado pelada pelados peladas grande grandes pequeno pequena pequenos pequenas mediano mediana medianos medianas laminado laminada laminadas maduro madura maduros maduras fino fina extra troceado troceada batido batidos derretido derretida fundido fundida ecologico ecologica lavado lavada tamizada tamizado exprimido virgen gordo gorda gordas hermoso buen buena medio media entero enteros entera enteras blando blanda cocido cocida cocidos cocidas hervido escurrido escurridos escurrida escurridas frio fria tibio tibia templada natural duro duros duras limpio limpia limpios limpias comun normal casero casera liquida liquido prensada crujiente triturado triturada natural gruesa grueso",
    kind: "queso lomo filete filetes ramilletes",
    spec: "rojo roja rojos rojas verde verdes amarillo amarilla blanco blanca blancos blancas negro negra negros negras morado morada dulce dulces picante picantes seco seca secos secas deshidratado deshidratada deshidratados deshidratadas ahumado ahumada salado salada salados tostado tostada tostadas tostados integral congelado congelada congelados congeladas serrano iberico iberica moreno morena desnatada semidesnatada crudo cruda crudas crudos mini baby griego",
    water: "agua hielo",
  },
  pl: {
    pack: "opakowanie opakowania opakowan opak paczka paczki paczek torebka torebki torebek saszetka saszetki kubek kubki kubka kartonik karton",
    x: "sztuka sztuki sztuk szt puszka puszki puszek sloik sloika sloiki sloikow butelka butelki peczek peczka peczki glowka glowki kostka kostki kostek laska laski lasek tabliczka tabliczki bochenek",
    spoon: "lyzke lyzeczke szklanke szczypte lyzka lyzki lyzek lyzeczka lyzeczki lyzeczek szczypta szczypty szczypt szklanka szklanki szklanek garsc garsci garstka zabek zabki zabkow galazka galazki galazek listek listki listkow lisc liscie lisci plaster plastry plastrow plasterek plasterki plasterkow kropla krople kropli kromka kromki kromek kawalek kawalki kawalkow odrobina filizanka filizanki",
    link: "z",
    stop: "z ze w we i na",
    or: "lub albo ew",
    and: "i oraz",
    cut: "do smaku|do dekorac|do posyp|do posmar|do smaż|do form|do podania|do wysmar|do natłu|do przybr|opcjonalnie|około|ok\\. |najlepiej|np\\. |w plaster|w kost|o zawartości|o temperat|bez skór|bez pest|na twardo|według uznania|ewentualnie|może być|\\+ ",
    safe: "swiezy swieza swieze swiezej swiezego swiezych swiezo czubata czubate plaska plaskie wytrawne wytrawny kwasny kwasna kwasne gotowane zlotego duzy duza duze duzych duzej duzego maly mala male malych malego malej sredni srednia srednie srednich sredniej posiekany posiekana posiekane posiekanej posiekanego posiekanych mielony mielona mielone mielonego mielonej mielonych starty starta starte startego startej drobno grubo pokrojony pokrojona pokrojone pokrojonej pokrojonych obrany obrana obrane obranych miekki miekkie miekkiego miekka zimny zimna zimne zimnego zimnej ciepla cieple cieplej cieplego letniej roztopiony roztopione roztopionego wycisniety wycisnietego ugotowany ugotowane ugotowanych dojrzaly dojrzale dojrzalych extra virgin sypki sypka drobny drobnego naturalny naturalnego naturalnej naturalna gesty gestego plaski nieduzy nieduze nieduzych gruboziarnistej drobnoziarnistej luskanych niesolonych namoczone konserwowy konserwowa",
    kind: "ser serek makaron filet filety korzen dzwonka ziarna",
    spec: "czerwony czerwona czerwone czerwonej czerwonego czerwonych zielony zielona zielone zielonej zielonego zielonych zolty zolta zolte zoltej zoltego bialy biala biale bialej bialego bialych czarny czarna czarne czarnego czarnej slodki slodka slodkie slodkiej slodkiego ostry ostra ostrej ostre ostrego suszony suszona suszone suszonych suszonej suszonego wedzony wedzona wedzone wedzonej wedzonego wedzonych mrozony mrozone mrozonych mrozonego brazowy brazowego gorzki gorzkiej gorzka gorzkie mleczna mlecznej nieslodzony nieslodzonego prazone prazonych solone solonych kiszony kiszonej",
    water: "woda wody wrzatek wrzatku lod lodu",
  },
  en: {
    pack: "pack packs packet packets package packages pkg box boxes bag bags carton cartons tub tubs sachet sachets pouch",
    x: "can cans tin tins jar jars bottle bottles bunch bunches head heads loaf loaves bulb bulbs stick sticks piece pieces cube cubes ball balls",
    spoon: "tablespoon tablespoons tbsp tbsps tbs teaspoon teaspoons tsp tsps cup cups pinch pinches dash dashes splash drizzle handful handfuls clove cloves slice slices sprig sprigs leaf leaves rasher rashers knob stalk stalks strip strips thumb drop drops scoop scoops shot shots glug grating",
    link: "of",
    stop: "of the a an with in and",
    or: "or",
    and: "and &",
    cut: "to taste|to serve|to garnish|for |plus |optional|at room|room temp|cut into|such as|about |approx|cut in|torn |if needed|if you|halved|juiced|zested|drained|chopped|finely|roughly|thinly|freshly chopped|leftover ",
    safe: "tinned natural soft instant unflavored crusty heaping vietnamese freshly-ground dutch-process fresh freshly large medium small ripe chopped minced sliced diced grated shredded peeled crushed ground finely roughly thinly coarsely beaten melted softened cooked organic free range free-range good quality squeezed heaped level big whole boneless skinless cold warm hot packed fine kosher flaky table extra virgin extra-virgin cubed drained rinsed halved quartered trimmed toasted divided pitted seedless plain store-bought homemade zested juiced picked cracked mature extra-mature cooled boiled lean thick thin long raw uncooked rashers leftover all-purpose granulated caster unsalted salted firm full-fat floury waxy flaked",
    kind: "cheese cheeses pasta fillet fillets chunk chunks root paste",
    spec: "red green yellow white black brown purple sweet dried smoked frozen dark light italian greek baby mini wild unsweetened sweetened low-sodium canned roasted spicy sun-dried streaky plum cherry english french mixed ruby sea",
    water: "water ice",
  },
  de: {
    pack: "packung packungen pck pkg packchen beutel becher tute tuten karton tutchen pckg",
    x: "stuck stucke stk dose dosen glas glaser flasche flaschen bund kopf kopfe knolle knollen stange stangen wurfel tafel tafeln rolle rollen kugel kugeln",
    spoon: "el tl essloffel teeloffel prise prisen tasse tassen handvoll zehe zehen zweig zweige zweigen blatt blatter scheibe scheiben schuss spritzer tropfen messerspitze msp streifen stiel stiele stangel",
    link: "von",
    stop: "von mit in und der die das vom",
    or: "oder",
    and: "und &",
    cut: "nach geschmack|nach belieben|zum |zur |für |ca\\. |etwa |optional|in stück|in würfel|in scheib|in streif|typ |type |bzw|evtl|\\d",
    safe: "frisch frische frischer frisches frischen gross grosse grosser grossen klein kleine kleiner kleines kleinen mittelgross mittelgrosse gehackt gehackte gehackter gerieben geriebene geriebener geriebenen gemahlen gemahlene gemahlener weich weiche kalt kalte kalter warm warmes lauwarm geschalt reife reifer zimmerwarm fein feines feiner geschmolzen gekocht gekochte bio unbehandelt unbehandelte ganz ganze flussig nativ natives extra",
    kind: "kase filet roschen",
    spec: "rot rote roter rotes roten grun grune gruner grunes grunen gelb gelbe gelber weiss weisse weisser weisses weissen schwarz schwarze schwarzer schwarzen braun brauner braune suss susse susser scharf scharfe scharfer getrocknet getrocknete getrockneter getrockneten gerauchert geraucherter geraucherte tiefgekuhlt tiefgekuhlte tk dunkle dunkler dunkel gerostet gerostete gesalzen gesalzene ungesalzene",
    water: "wasser eis eiswurfel",
  },
  fr: {
    pack: "paquet paquets sachet sachets barquette barquettes brique briques",
    x: "piece pieces botte bottes bouteille bouteilles boite boites pot pots tete tetes tablette tablettes bocal bocaux baton batons cube cubes boule boules rouleau rouleaux conserve",
    spoon: "c cuillere cuilleres cuiller cuillers cs cc cas cac pincee pincees gousse gousses brin brins branche branches feuille feuilles tranche tranches rondelle rondelles poignee poignees tasse tasses verre verres filet noix goutte gouttes bouquet bouquets morceau morceaux louche trait pave paves pointe tige tiges",
    link: "de du des d' à a soupe cafe s c",
    stop: "de du des la le les d l au aux a avec en et un une",
    or: "ou",
    and: "et",
    cut: "pour |selon |au goût|facultatif|environ|en morceaux|en dés|en rondelles|en tranches|en cubes|à température|coupé|haché|émincé|du moulin|non traité|prêt |avec |bien |finement |fraîchement |\\d",
    safe: "rases rase soluble effilees effilee crus cru frais fraiche fraiches gros grosse grosses petit petite petits petites moyen moyenne moyens moyennes hache hachee haches hachees rape rapee moulu moulue mou fondu fondue fin fine fins extra vierge coupe coupee emince emincee pele pelee bio nature entier entiere entiers mure mures cuit cuite cuits cuites pur liquide epaisse epais denoyautees decortiquees alimentaire brut battu battus grille grilles beau belle belles",
    kind: "fromage filet filets tiges tablette",
    spec: "rouge rouges vert verte verts vertes jaune jaunes blanc blanche blancs blanches noir noire noirs noires roux rousse doux douce seche sechee seches sechees sec secs deshydrate deshydratee deshydratees fume fumee fumes fumees sale salee sales salees grillees torrefie surgele surgeles plat",
    water: "eau glacons glace",
  },
  pt: {
    pack: "pacote pacotes caixa caixas caixinha saqueta saquetas embalagem embalagens envelope envelopes",
    x: "unidade unidades un lata latas garrafa garrafas maco macos molho molhos cabeca cabecas peca pecas tablete tabletes barra barras vidro vidros frasco frascos cubo cubos pau paus copinho",
    spoon: "colher colheres c pitada pitadas xicara xicaras copo copos dente dentes ramo ramos raminho folha folhas fatia fatias rodela rodelas punhado fio gota gotas chavena chavenas pedaco pedacos tira tiras colherzinha",
    link: "de do da dos das d' sopa cha cafe sobremesa sobr",
    stop: "de do da dos das o a os as com em e um uma para no na",
    or: "ou",
    and: "e",
    cut: "a gosto|q\\.? ?b|para |p/ |opcional|se preferir|cortad|picad|em cubos|em rodelas|em fatias|em pedaços|sem pele|sem o |sem a |à temperatura|em temperatura|bem |c/ |aprox|cerca de|tipo |finamente |\\d",
    safe: "moidas moidos fatiado fatiada claro neutra pronto meio picadas fresco fresca frescos frescas picado picada picados picadas ralado ralada ralados grande grandes pequeno pequena pequenos pequenas medio media medios medias moido moida derretida derretido amolecida cozido cozida cozidos cozidas maduro madura maduras fino fina extra virgem gelado gelada morno morna descascado descascada descascadas espremido inteiro inteiros batido batida peneirada cheia cheias rasa rasas culinaria caseiro medias raladas triturado triturada soro",
    kind: "queijo filete miolo gomos",
    spec: "vermelho vermelha vermelhos vermelhas verde verdes amarelo amarela branco branca brancos preto preta pretos roxo roxa doce doces picante seco seca secos secas fumado fumada defumado defumada salgado salgada integral congelado congelada congelados torrado torrada mascavo magro gordo",
    water: "agua gelo",
  },
  nl: {
    pack: "pak pakje pakjes pakken zak zakje zakjes zakken doos doosje bakje bakjes beker bekers",
    x: "stuk stuks blik blikje blikjes blikken fles flesje flessen bos bosje bosjes pot potje potjes krop kroppen bol bollen struik stronk stokje stokjes aantal reep blokje blokjes",
    spoon: "el tl eetlepel eetlepels theelepel theelepels soeplepel soeplepels snuf snufje snufjes teen teentje teentjes tenen takje takjes tak takken blaadje blaadjes blad snuifje snuifjes kneepje kneepjes plak plakje plakjes plakken sneetje sneetjes sneden handje handjes handvol kop kopje kopjes scheut scheutje scheutjes glas glaasje druppel druppels mespunt partje partjes schijf schijfjes stengel stengels klontje beetje",
    link: "van",
    stop: "van met in en de het een op",
    or: "of",
    and: "en &",
    cut: "naar smaak|voor |om |optioneel|bijv|in blokjes|in plakjes|in stuk|in reep|in ring|op kamertemp|ongeveer|circa|ca\\. |uit |eventueel|fijngesneden|\\+|\\d",
    safe: "halve lichte soepele sterke afgekoelde feestelijke zelfgemaakte vers verse grote groot kleine klein middelgrote gehakt gehakte geraspt geraspte gesneden fijngehakt fijngehakte fijngesneden gemalen geperst gesmolten zachte zacht gepeld gepelde geschild geschilde rijpe koude lauw lauwwarm warm biologische gekookt gekookte extra vierge vergine milde fijn fijne grof grove uitgelekt hele heel dikke dunne halfvolle rauwe rauw vacuumverpakte hollandse",
    kind: "kaas filet filets wijnazijn",
    spec: "rode rood groene groen gele geel witte wit zwarte zwart bruine bruin zoete zoet scherpe gedroogd gedroogde gerookt gerookte diepvries gezouten ongezouten geroosterde geroosterd donkere puur pure mini baby griekse gemengde platte",
    water: "water ijs ijsblokjes ijsklontjes",
  },
};

export const FOOD_CATEGORIES = new Set("fruits vegetables dairy grains drinks snacks condiments frozen breads pastries cakes beef_pork poultry cold_cuts fish_fresh shellfish smoked_cured_fish wine beer spirits mixers natural_remedies household other".split(" "));

/** In the dictionary by their English name; most people have them at home. */
export const STAPLES = new Set([
  "salt", "sea salt", "table salt", "fine salt", "coarse salt", "salt flakes", "sea salt flakes",
  "pepper", "black pepper", "white pepper", "ground pepper", "ground black pepper", "peppercorns", "black peppercorns",
  "oil", "olive oil", "extra virgin olive oil", "sunflower oil", "vegetable oil", "cooking oil", "canola oil", "rapeseed oil",
]);

/** What recipes call a product, by its English name in the dictionary. */
const also = (text: string): [string, string][] => text.trim().split(/\s*[|\n]\s*/).filter(Boolean).map(x => x.split("=").map(y => y.trim()) as [string, string]);
export const ALSO: Record<string, [name: string, en: string][]> = {
  es: also(`
    mermelada de higos=jam | mazorca de maíz=corn | tomate frito=tomato sauce | tomate triturado en conserva=crushed tomatoes | tomate triturado=crushed tomatoes | crema de vinagre balsámico=balsamic vinegar | salsa de soja oscura=soy sauce | salsa de soja clara=soy sauce | aguja de cerdo=pork
    yema=egg | yemas de huevo=egg | clara=egg | claras de huevo=egg | clara de huevo=egg | yema de huevo=egg | huevo duro=egg | huevos cocidos=egg
    ralladura de limón=lemon | piel de limón=lemon | corteza de limón=lemon | cáscara de limón=lemon | zumo de limón=lemon juice | jugo de limón=lemon juice | jugo de limones=lemon juice
    piel de naranja=orange | ralladura de naranja=orange | corteza de naranja=orange | ralladura de lima=lime | zumo de lima=lime
    pimentón dulce=paprika | pimentón picante=paprika | pimentón de la vera=paprika | pimentón=paprika | sal en escamas=salt | sal gorda=salt | sal gruesa=salt | sal marina=salt
    pimienta=black pepper | pimienta negra=black pepper | pimienta en grano=black pepper | aceite=olive oil | aceite de oliva virgen extra=olive oil | AOVE=olive oil
    caldo de pescado=stock cube | fumet=stock cube | caldo de carne=beef broth | caldo de pollo=chicken broth | caldo de verduras=vegetable broth
    azafrán=saffron | hebras de azafrán=saffron | gambón=shrimp | langostino=shrimp | gambas peladas=shrimp | levadura prensada=yeast | levadura fresca=yeast | levadura de panadería=yeast | levadura en polvo=baking powder | levadura química=baking powder | impulsor=baking powder | polvo de hornear=baking powder
    nata para montar=whipping cream | nata=cream | nata líquida=cream | nata para cocinar=cooking cream | masa de hojaldre=puff pastry | hojaldre=puff pastry
    carne de ternera=beef | carne de cerdo=pork | costilla de ternera=beef short ribs | costillas de cerdo=pork ribs | panko=breadcrumbs | setas deshidratadas=dried mushrooms | queso gouda=gouda | queso gouda=gouda
    salsa worcestershire=worcestershire sauce | salsa perrins=worcestershire sauce | chocolate fondant=dark chocolate | chocolate para postres=dark chocolate | vino de jerez=sherry | diente de ajo=garlic | dientes de ajo=garlic | hoja de laurel=bay leaf | hojas de laurel=bay leaf
    azúcar glas=icing sugar | azúcar glass=icing sugar | azúcar impalpable=icing sugar | placas de canelones=cannelloni | harina de repostería=flour | harina de fuerza=bread flour | harina de trigo=flour | harina común=flour | leche entera=whole milk | palta=avocado`),
  pl: also(`
    papryka ostra=paprika | papryka słodka=paprika | papryka mielona=paprika | papryka w proszku=paprika | papryka wędzona=paprika | kwaśna śmietana=sour cream | karp=fish | twaróg sernikowy=quark | ekstrakt z wanilii=vanilla extract | korzeń pietruszki=parsley root | seler korzeniowy=celeriac | seler=celeriac | bulion warzywny koncentrat=vegetable broth | koncentrat bulionu warzywnego=vegetable broth | ziele angielskie=allspice | wino białe=white wine | wino czerwone=red wine | musztarda francuska=mustard | skórka z 1 pomarańczy=orange | puszka zielonego groszku=canned peas | tłuszcz do smażenia=vegetable oil
    żółtko=egg | białko=egg | żółtka jaj=egg | białka jaj=egg | jajko ugotowane na twardo=egg | jajka na twardo=egg
    marchewka=carrot | grzyby suszone=dried mushrooms | suszone podgrzybki=dried mushrooms | sok z cytryny=lemon juice | sok cytrynowy=lemon juice | skórka z cytryny=lemon | sok z połowy cytryny=lemon | sok z limonki=lime | skórka z pomarańczy=orange
    ser mascarpone=mascarpone | serek mascarpone=mascarpone | cukier z wanilią=vanilla sugar | cukier wanilinowy=vanilla sugar | cukier z prawdziwą wanilią=vanilla sugar | filet z piersi indyka=turkey breast | filet z piersi kurczaka=chicken breast | pierś z kurczaka=chicken breast | orzechy pistacjowe=pistachio
    serek kremowy=cream cheese | kukurydza z puszki=canned corn | kukurydza konserwowa=canned corn | szynka=ham | kiełki=bean sprouts | mięso wołowe=beef | wołowina=beef | wołowina bez kości=beef | mięso wieprzowe=pork | mięso mielone=ground meat
    śmietana=sour cream | śmietana 30%=heavy cream | śmietana 36%=heavy cream | śmietanka 30%=heavy cream | śmietanka 36%=heavy cream | śmietanka kremówka=heavy cream | śmietana kremówka=heavy cream
    bulion drobiowy=chicken broth | bulion wołowy=beef broth | bulion warzywny=vegetable broth | bulion=vegetable broth | rosół=chicken broth | oliwa=olive oil | oliwa z oliwek=olive oil | olej=sunflower oil | olej roślinny=vegetable oil | olej do smażenia=vegetable oil
    pomidorki cherry=cherry tomato | pomidorki koktajlowe=cherry tomato | niebieski ser pleśniowy=blue cheese | ser pleśniowy=blue cheese | ser twarogowy=quark | twaróg=quark | czekolada deserowa=dark chocolate | gorzka czekolada=dark chocolate
    musztarda=mustard | musztarda sarepska=mustard | majonez=mayonnaise | sól=salt | sól morska=salt | pieprz=black pepper | pieprz czarny=black pepper | pieprz czarny mielony=black pepper | ząbek czosnku=garlic | ząbki czosnku=garlic | listek laurowy=bay leaf
    cukier puder=icing sugar | mąka=flour | mąka pszenna=flour | drożdże świeże=yeast | drożdże=yeast | proszek do pieczenia=baking powder | natka pietruszki=parsley | natka=parsley | koperek=dill | masło=butter`),
  en: also(`
    confectioners' sugar=icing sugar | powdered sugar=icing sugar | espresso powder=instant coffee | graham cracker crumbs=biscuits | semisweet chocolate=dark chocolate | red pepper flakes=chilli flakes | italian seasoning=oregano | mixed herbs=oregano | brown muscovado sugar=brown sugar | muscovado sugar=brown sugar | chuck roast=beef | gold potatoes=potato | milk powder=powdered milk | nonfat milk powder=powdered milk | chopped tomatoes=chopped tomatoes | cannellini beans=cannellini bean | sultanas=raisin
    egg yolk=egg | egg white=egg | hard-boiled egg=egg | garlic clove=garlic | thyme leaves=thyme | rosemary leaves=rosemary | parsley leaves=parsley | bay leaves=bay leaf | scallion=spring onion | spring onion=spring onion
    beef stock=beef broth | beef stock cube=beef broth | chicken stock=chicken broth | chicken stock cube=chicken broth | vegetable stock=vegetable broth | vegetable stock cube=vegetable broth | fish stock cube=stock cube | stock cube=vegetable broth
    lemon zest=lemon | zest of lemon=lemon | juice of lemon=lemon | orange zest=orange | lime zest=lime | lime juice=lime | freshly squeezed lemon juice=lemon juice
    gruyere cheese=gruyère | gruyère cheese=gruyère | mozzarella cheese=mozzarella | cheddar=cheddar cheese | parmesan=parmesan | parmesan=parmesan | feta cheese=feta | cumin seeds=cumin | cayenne=cayenne pepper
    white fish=white fish | baby potatoes=potato | new potatoes=potato | yellow potatoes=potato | floury potatoes=potato | waxy potatoes=potato | sundried tomato=sun-dried tomatoes | sundried tomatoes=sun-dried tomatoes | sun-dried tomato=sun-dried tomatoes
    fusilli pasta=fusilli | penne pasta=penne | spaghetti pasta=spaghetti | roast turkey=turkey | flaked almonds=almond | almond flakes=almond | bacon lardons=bacon | streaky bacon=bacon | tuscan kale=kale | sourdough bread=sourdough bread
    plain flour=flour | all-purpose flour=flour | self-raising flour=self-rising flour | caster sugar=sugar | granulated sugar=sugar | icing sugar=icing sugar | confectioners sugar=icing sugar | light brown sugar=brown sugar | soft brown sugar=brown sugar
    double cream=heavy cream | heavy whipping cream=heavy cream | single cream=cream | pepper=black pepper | ground pepper=black pepper | freshly ground black pepper=black pepper | kosher salt=salt | flaky sea salt=salt | sea salt=salt | sea salt flakes=salt | neutral oil=vegetable oil
    dry sherry=sherry | cornflour=cornstarch | corn starch=cornstarch | bicarbonate of soda=baking soda | courgette=zucchini | aubergine=eggplant | coriander leaves=cilantro | chocolate shavings=dark chocolate | tomato puree=tomato paste | vanilla bean paste=vanilla extract | chipolatas=sausage`),
  de: also(`
    Erdnüsse=peanut | Brokkoliröschen=broccoli | Currypaste=curry | Cayenne-Pfeffer=cayenne pepper | Cayennepfeffer=cayenne pepper | Pfeffer aus der Mühle=black pepper | Zimtstange=cinnamon
    Eigelb=egg | Eiweiß=egg | Eidotter=egg | Zitronensaft=lemon juice | Saft einer Zitrone=lemon | Zitronenschale=lemon | Zitronenabrieb=lemon | Orangenschale=orange | Limettensaft=lime | Knoblauchzehe=garlic | Knoblauchzehen=garlic | Lorbeerblatt=bay leaf | Lorbeerblätter=bay leaf
    Ananasstücke=pineapple | Ananasstücke=pineapple | Zartbitter-Schokolade=dark chocolate | Zartbitterschokolade=dark chocolate | dunkle Schokolade=dark chocolate | Schmand=sour cream | saure Sahne=sour cream | Sauerrahm=sour cream | Sahne=cream | Schlagsahne=whipping cream | Schlagobers=whipping cream
    Weizenmehl=flour | Mehl=flour | Dinkelmehl=spelt flour | Puderzucker=icing sugar | Staubzucker=icing sugar | Vanillezucker=vanilla sugar | Speisestärke=cornstarch | Stärke=cornstarch | Backpulver=baking powder | Natron=baking soda | Hefe=yeast | Trockenhefe=yeast | frische Hefe=yeast
    Pfeffer=black pepper | schwarzer Pfeffer=black pepper | Salz=salt | Meersalz=salt | Öl=vegetable oil | Pflanzenöl=vegetable oil | Rapsöl=vegetable oil | Olivenöl=olive oil | Gemüsebrühe=vegetable broth | Hühnerbrühe=chicken broth | Rinderbrühe=beef broth | Gemüsebrühpulver=vegetable broth
    Rinderhackfleisch=ground beef | Hackfleisch=ground meat | Hähnchenbrust=chicken breast | Hähnchenbrustfilet=chicken breast | Speckwürfel=bacon | Frühlingszwiebeln=spring onion | Lauchzwiebeln=spring onion | Paprikapulver=paprika | Paniermehl=breadcrumbs | Semmelbrösel=breadcrumbs | Kartoffeln=potato | Röstzwiebeln=fried onions`),
  fr: also(`
    cacao en poudre non sucré=cocoa powder | cacao en poudre=cocoa powder | café soluble=instant coffee | café=coffee | amandes effilées=almond | jambon cru=ham | jus d'1/2 citron=lemon | bâton de cannelle=cinnamon
    jaune d'oeuf=egg | jaunes d'oeufs=egg | blanc d'oeuf=egg | blancs d'oeufs=egg | oeuf dur=egg | gousse d'ail=garlic | ail=garlic | jus de citron=lemon juice | zeste de citron=lemon | jus d'orange=orange juice | zeste d'orange=orange | jus de citron vert=lime | zeste de citron vert=lime
    poivre=black pepper | poivre noir=black pepper | poivre noir en grains=black pepper | poivre blanc=black pepper | poivre moulu=black pepper | sel=salt | sel fin=salt | gros sel=salt | fleur de sel=salt | huile=vegetable oil | huile neutre=vegetable oil | huile d'olive=olive oil | huile végétale=vegetable oil
    sucre en poudre=sugar | sucre=sugar | sucre semoule=sugar | sucre de canne=brown sugar | sucre roux=brown sugar | cassonade=brown sugar | sucre glace=icing sugar | sucre vanillé=vanilla sugar | farine de blé=flour | farine=flour | maïzena=cornstarch | fécule de maïs=cornstarch
    levure chimique=baking powder | levure de boulanger=yeast | levure boulangère=yeast | bicarbonate=baking soda | sirop d'érable=maple syrup | yaourt à la grecque=greek yogurt | yaourt grec=greek yogurt | pavé de saumon=salmon | saumon=salmon | suprêmes de poulet=chicken breast | blancs de poulet=chicken breast | filet de poulet=chicken breast
    noix de saint-jacques=scallop | noix de muscade=nutmeg | muscade=nutmeg | noix de pécan=pecan | noix de muscade en poudre=nutmeg | champignons de paris=mushrooms | champignons=mushrooms | bouillon de volaille=chicken broth | bouillon de poulet=chicken broth | bouillon de légumes=vegetable broth | bouillon de boeuf=beef broth
    pomme verte=apple | pomme reinette=apple | glace au chocolat=ice cream | noisettes=hazelnut | gélatine=gelatin | feuille de gélatine=gelatin | crème liquide=cream | crème fleurette=whipping cream | crème liquide entière=heavy cream | crème fraîche=crème fraîche | crème=cream | pâte feuilletée=puff pastry | pâte brisée=shortcrust pastry
    chocolat noir=dark chocolate | chocolat pâtissier=dark chocolate | lardons=bacon | échalote=shallot | persil plat=parsley | feuille de laurier=bay leaf | laurier=bay leaf | lait concentré=evaporated milk | cidre=cider | dattes=date`),
  pt: also(`
    sultanas=raisin | miolo de noz=walnut | nozes=walnut | açúcar mascavado=brown sugar | queijo-creme=cream cheese | folhas de gelatina=gelatin | gelatina=gelatin | frutos silvestres=frozen mixed berries | presunto=ham | catchup=ketchup | molho shoyu=soy sauce | molho de soja=soy sauce | molho de soja shoyu=soy sauce | salsa=parsley | cebolinha=chives
    gema=egg | gemas=egg | clara=egg | claras=egg | claras de ovo=egg | gemas de ovo=egg | dente de alho=garlic | dentes de alho=garlic | casca de limão=lemon | raspas de limão=lemon | raspa de limão=lemon | sumo de limão=lemon juice | suco de limão=lemon juice | casca de laranja=orange | raspas de laranja=orange | sumo de laranja=orange juice | suco de laranja=orange juice
    farinha de trigo=flour | farinha=flour | farinha com fermento=self-rising flour | amido de milho=cornstarch | maisena=cornstarch | maizena=cornstarch | bolacha maisena=biscuits | biscoito maisena=biscuits | biscoito maizena=biscuits | bolacha maria=biscuits | bolacha maisena=cookies | biscoito maisena=cookies
    chocolate em pó=cocoa powder | achocolatado=cocoa powder | cacau em pó=cocoa powder | leite de vaca=milk | leite=milk | creme de leite=cream | creme de leite sem soro=cream | nata=cream | natas=cream | natas para bater=whipping cream | cenoura=carrot | banha=lard | canela em pó=cinnamon | canela=cinnamon
    óleo=vegetable oil | óleo de soja=vegetable oil | óleo vegetal=vegetable oil | óleo de girassol=sunflower oil | azeite=olive oil | azeite de oliva=olive oil | estrela de anis=star anise | vinho do porto=port wine | frutos vermelhos=frozen mixed berries | frutos vermelhos=frozen berries
    fermento de padeiro=yeast | fermento biológico=yeast | fermento em pó=baking powder | fermento químico=baking powder | fermento para bolos=baking powder | fermento p/ bolos=baking powder | fermento=baking powder | chocolate meio-amargo=dark chocolate | chocolate meio amargo=dark chocolate | chocolate de culinária=dark chocolate | raspas de chocolate=dark chocolate
    pickles=gherkin | sal=salt | sal grosso=salt | pimenta=black pepper | pimenta-do-reino=black pepper | pimenta preta=black pepper | açúcar em pó=icing sugar | açúcar de confeiteiro=icing sugar | açúcar mascavo=brown sugar | açúcar refinado=sugar | folha de louro=bay leaf | caldo de galinha=chicken broth | caldo de legumes=vegetable broth | tabasco=hot sauce | carne moída=ground beef | peito de frango=chicken breast | cheiro-verde=parsley`),
  nl: also(`
    balsamico azijn=balsamic vinegar | balsamicoazijn=balsamic vinegar | balsamico crème=balsamic vinegar | steranijs=star anise | steranijsjes=star anise | kaneelstokje=cinnamon | kaneelstok=cinnamon | rode wijnazijn=red wine vinegar | laurier=bay leaf | espresso=coffee | koffie=coffee | tomatenketchup=ketchup | arachideolie=vegetable oil | blauwe bessen=blueberry | bramen=blackberry | stoofperen=pear | hacheevlees=beef | riblappen=beef | kogelbiefstuk=beef steak | eendenborstfilet=duck breast | worchestershiresaus=worcestershire sauce | cornichons=gherkin | framboos=raspberry | frambozen=raspberry | walnoot=walnut | walnoten=walnut | rode wijn=red wine | snijbonen=green beans
    eidooier=egg | eierdooier=egg | eiwit=egg | teentje knoflook=garlic | citroensap=lemon juice | sap van citroen=lemon | citroenrasp=lemon | sinaasappelrasp=orange | limoensap=lime | limoenrasp=lime | peper=black pepper | zwarte peper=black pepper | zout=salt | zeezout=salt | grof zeezout=salt | olie=vegetable oil | olie met neutrale smaak=vegetable oil | olijfolie=olive oil | zonnebloemolie=sunflower oil
    garnalen=shrimp | hollandse garnalen=shrimp | paprikapoeder=paprika | parmezaanse kaas=parmesan | parmezaan=parmesan | parmezaanse kaas=parmesan | parmezaan=parmesan | spekblokjes=bacon | spekreepjes=bacon | ontbijtspek=bacon | spek=bacon | haricots verts=green beans | sperziebonen=green beans | tortilla wraps=tortilla | tortilla's=tortilla | tarwebloem tortilla's=tortilla | tortilla wraps=tortilla | tarwebloem tortilla's=tortilla
    roomboter=butter | boter=butter | tonijn=tuna | kappertjes=capers | kappertjes op azijn=capers | dijon mosterd=mustard | dijonmosterd=mustard | mosterd=mustard | witte basterdsuiker=sugar | basterdsuiker=brown sugar | bruine basterdsuiker=brown sugar | kristalsuiker=sugar | fijne kristalsuiker=sugar | suiker=sugar | poedersuiker=icing sugar | vanillesuiker=vanilla sugar | bloem=flour | tarwebloem=flour | zelfrijzend bakmeel=self-rising flour | maizena=cornstarch
    amandelschilfers=almond | amandelschaafsel=almond | risottorijst=arborio rice | risottorijst=arborio rice | kalfsfond=beef broth | groentebouillonpasta=vegetable broth | groentebouillon=vegetable broth | groentebouillonblokje=vegetable broth | bouillonblokje=vegetable broth | kippenbouillon=chicken broth | runderbouillon=beef broth | tabasco=hot sauce | granaatappelpitten=pomegranate | granaatappelpitjes=pomegranate | pistachenoten=pistachio | varkensworst=sausage
    voedingskleurstof=food coloring | korianderpoeder=coriander | honingtomaten=cherry tomato | cherrytomaten=cherry tomato | cherrytomaatjes=cherry tomato | slagroom=whipping cream | room=cream | kookroom=cooking cream | bakpoeder=baking powder | gist=yeast | gedroogde gist=yeast | gehakt=ground meat | rundergehakt=ground beef | kipfilet=chicken breast | bosui=spring onion | bosuitjes=spring onion | laurierblaadje=bay leaf | laurierblad=bay leaf | briochebrood=brioche`),
};
