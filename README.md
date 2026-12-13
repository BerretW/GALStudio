# GAL Studio (V1.0 + V2 Obecná digitální laboratoř)

Webové EDA IDE pro programovatelné logické obvody **GAL16V8 (DIP20)**, **GAL22V10 (DIP24)** a standardní logické obvody řady **74HCTxx** s kompletním pracovním postupem: zdrojový kód **CUPL** nebo **grafické schéma hradel** → kompilace / syntéza a booleovská optimalizace → fitting do makrobuňky → generování **JEDEC** → interaktivní multi-čip digitální simulace → logický analyzátor, testovací sekvence a porovnání ekvivalence.

V lokálním vývojovém režimu se projekty ukládají do **IndexedDB**. Docker nasazení používá vlastní **PostgreSQL** databázi, uživatelské účty a Cloudflare Tunnel pro veřejné HTTPS. Výpočty simulace běží v dedikovaném **Web Workeru**.

---

## Nasazení na server přes Docker Compose

Požadavky: Linux server s Docker Engine a pluginem Docker Compose v2 a existující Cloudflare Tunnel. Aplikace naslouchá pouze na `127.0.0.1:3003`; porty 80 a 443 na serveru nepotřebuje.

1. Nahrajte obsah repozitáře do adresáře na serveru včetně `package-lock.json`. Docker build tento soubor vyžaduje pro `npm ci`; při nasazení přes Git jej nezapomeňte zahrnout do commitu.
2. V adresáři projektu spusťte:

   ```bash
   docker compose up -d --build
   ```

3. V Cloudflare Tunnel nastavte veřejnou doménu a službu `http://127.0.0.1:3003`, pokud cloudflared běží přímo na serveru nebo v hostitelské síti. Pokud běží v samostatném kontejneru, připojte jej k síti `galstudio_internal` a jako službu nastavte `http://app:3000` (jeho vlastní `127.0.0.1` není server).
4. Otevřete nakonfigurovanou doménu přes HTTPS a na úvodní stránce vytvořte heslo správce. Jeho přihlašovací jméno je `admin`; nastavení účtu je jednorázové.

Při přechodu ze starší konfigurace s Caddy použijte `docker compose up -d --build --remove-orphans`, aby se odstranil starý kontejner Caddy; tento přepínač odstraní i případné další osiřelé kontejnery projektu.

Databáze, heslo databáze a tajný klíč relace jsou uloženy v persistentních Docker volumes. Databáze není vystavena na veřejném portu. Přihlašovací heslo správce se ukládá jako hash; relace používá zabezpečenou `HttpOnly` cookie.

### Účty a spolupráce

Po přihlášení otevřete v horní liště **Účet a správa**. Správce zde vytváří uživatelské účty s počátečním heslem a nastavuje pravidla nových hesel. Počáteční heslo předejte bezpečnou cestou; každý uživatel si ho může ve stejném panelu změnit. Změna hesla odhlásí ostatní relace daného účtu.

Po otevření aplikace se zobrazí stránka **Projekty** se složkami **Vlastní projekty**, **Demo projekty** a případně **Sdílené se mnou**. Kliknutím na projekt otevřete editor; tlačítko **Projekty** v jeho horní liště vás vrátí na přehled. Rozpracované změny při návratu zůstanou zachovány.

Vlastník projektu může tlačítkem **Sdílet** přidat konkrétního uživatele jako čtenáře nebo editora. Editor může projekt upravovat, ale nemůže ho smazat ani sdílet. Vlastní projekty ostatních uživatelů nejsou bez sdílení dostupné. Čtenář si může vytvořit vlastní kopii.

Vlastník může také vytvořit odkaz: **čtení** dovolí komukoli s odkazem zobrazit zdroj, zjednodušený náhled schématu a stáhnout celý projekt i bez přihlášení; **editor** vyžaduje přihlášení. Přihlášený čtenář otevře projekt v IDE bez možnosti jej uložit. Odkaz považujte za tajný a předejte jej jen zamýšleným příjemcům. Po vytvoření jej zkopírujte, později už jeho hodnotu nelze zobrazit. Zrušení odkazu odebere přístup získaný tímto odkazem, nikoli samostatně udělená oprávnění.

Ukládání kontroluje verzi projektu. Pokud někdo mezitím uložil změny, pozdější uložení se odmítne a zobrazí se upozornění. Před obnovením stránky můžete své neuložené změny zachovat přes **Projekty → Exportovat projekt**.

Při aktualizaci ze starší jedno-uživatelské verze se stávající heslo i projekty přiřadí účtu `admin`; po aktualizaci se znovu přihlaste. Před migrací zazálohujte databázi.

### Výchozí pravidla hesel

Dokud správce neuloží pravidla v administraci, lze jejich výchozí hodnoty určit v `.env`: minimální délku (`PASSWORD_MIN_LENGTH`, výchozí hodnota 12), minimální počet druhů znaků (`PASSWORD_MIN_TYPES`, 0 až 4, výchozí hodnota 0) a jednotlivé povinné druhy (`PASSWORD_REQUIRED_TYPES`):

```dotenv
PASSWORD_MIN_LENGTH=12
PASSWORD_MIN_TYPES=3
PASSWORD_REQUIRED_TYPES=uppercase,digit
```

Povolené druhy jsou `lowercase` (malá písmena), `uppercase` (velká písmena), `digit` (číslice) a `symbol` (speciální znaky). Po úpravě `.env` spusťte `docker compose up -d`. Pravidla uložená v administraci mají přednost před `.env` a platí při vytváření a změně hesla; stávající hesla se nemění.

### Aktualizace a záloha

Pro aktualizaci nahrajte nové soubory repozitáře a spusťte stejný příkaz:

```bash
docker compose up -d --build
```

Server při startu automaticky provede dosud nepoužité SQL migrace z `server/migrations/` ještě před zpřístupněním aplikace. Migrace se zaznamenávají v databázi a každá běží v transakci. Před aktualizací doporučujeme databázi zazálohovat:

```bash
docker compose exec -T db pg_dump -U galstudio -d galstudio > galstudio-backup.sql
```

`docker compose down` kontejnery zastaví, ale data ponechá. **Nepoužívejte `docker compose down -v`**, pokud nechcete smazat databázi a vygenerovaná tajemství.

---

## Lokální spuštění a testy

Požadavky: **Node.js 22.12+** a **npm**.

```bash
# 1. Instalace závislostí
npm install

# 2. Spuštění vývojového serveru (http://localhost:3000)
npm run dev

# 3. Spuštění automatizovaných testů (Vitest)
npm test

# 4. Produkční build
npm run build
```

Lokální vývojový server používá IndexedDB bez přihlášení. Produkční Docker build zapíná API pro PostgreSQL; veškeré fonty (`@fontsource/ibm-plex-sans`, `@fontsource/jetbrains-mono`) a Monaco Editor jsou zabalené lokálně.

---

## Architektura aplikace

Jádro aplikace je striktně odděleno od Reactu, DOM a úložiště prohlížeče (`src/core/` lze spustit i v čistém Node/CLI prostředí nebo v testech):

- `src/core/types/` — typované datové kontrakty pro AST, LogicIR, profily obvodů, 74HCTxx, syntézu, porovnání, JEDEC, simulátor a verzovaný JSON formát projektů.
- `src/core/devices/` — explicitní profily **GAL16V8D-15LP** (DIP20, 2194 pojistek, globální režimy Simple/Complex/Registered), **GAL22V10D-15LP** (DIP24, 5892 pojistek, asymetrické kapacity 8–16 PT + globální `AR`/`SP`) a datově definované profily standardních obvodů **74HCT00**, **74HCT04**, **74HCT08**, **74HCT32**, **74HCT86**, **74HCT244** (3-stavové `OE` → `Z`) a **74HCT688** (8-bitový komparátor `/P=Q`).
- `src/core/cupl/` — lexikální analyzátor, parser, sémantický analyzátor a jednotný kompilátor.
- `src/core/ir/` — cílově nezávislá reprezentace `LogicIR` a booleovský SOP minimalizátor (absorpce, slučování krychlí vzdálenosti 1, odstraňování redundantních implikantů).
- `src/core/fitter/` — mapování na makrobuňky OLMC, kontrola konfliktů pinů, limitů produktových členů, zpětných vazeb a De Morganova inverze polarity.
- `src/core/jedec/` — JEDEC encoder/decoder (`QP`, `QF`, `F`, `G`, `L`, `C` 16-bit fuse checksum, `STX/ETX` přenosový součet) a rekonstrukce spustitelného `CompiledGalModel` přímo z pojistek.
- `src/core/synth/` — V2 grafická syntéza vybraného podgrafu hradel/74HCTxx do `GAL16V8D`/`GAL22V10D` (`schematicSynth.ts`) a engine pro oddělené hodnocení **funkční shody** (`Ideal Logic`) a **časové shody** (`Timing Simulation`) na identických vstupních vektorech (`comparator.ts`).
- `src/core/sim/` — deterministický event-driven simulátor v celočíselném virtuálním čase (`ps`), 4-stavová logika (`0`, `1`, `Z`, `X`), více čipů GAL i 74HCTxx v jednom schématu, hradla (`AND`, `OR`, `NAND`, `NOR`, `XOR`, `NOT`, `DFF`), detekce konfliktů budičů a kombinačních smyček, režimy `Ideal Logic` a `Timing`, vyhodnocování assertions, CSV/VCD export.
- `src/core/workers/` — Web Worker (`simWorker.ts`) a `SimulationClient`.
- `src/core/project/` — úložiště IndexedDB pro lokální vývoj a serverový adaptér pro Docker, verzovaný JSON import/export, kontrola kompatibility při změně čipu a 7 ukázkových projektů (5 × V1 + 2 × V2).
- `src/ui/` — Monaco CUPL Editor, SVG Virtuální laboratoř (s hradly, 74HCTxx pouzdry a výběrem podgrafu), `Compare (V2)` pohled, Canvas Logický analyzátor, Pinout, Resource Viewer, Fuse Map Viewer, Test Sequences a Compilation Report.

---

## Podporovaná podmnožina CUPL a omezení

Podporováno:
- Hlavička: `Name`, `Partno`, `Date`, `Rev`, `Designer`, `Company`, `Assembly`, `Location`, `Device`.
- Deklarace pinů: `PIN N = [!]nazev;`, pinové rozsahy `PIN [2..5] = [A0..A3];`.
- Seskupení: `FIELD nazev = [A15..A12];` a porovnání polí `ADDR:['h'8000..'h'FFFF]`, `SEL:'b'01`.
- Operátory: `!` (NOT), `&` (AND), `#` (OR), `$` (XOR), závorky `(...)`.
- Číselné soustavy: `'b'`, `'h'`, `'d'`, `'o'` a desítkové konstanty.
- Přípony makrobuněk: `.D` (registrovaný D-klopný obvod), `.OE` (výstupní povolení), `.AR` a `.SP` (pouze GAL22V10).
- Pravdivostní tabulky: `TABLE vstup => vystup { ... }`.
- Komentáře: `/* ... */` a `// ...`.

Omezení a explicitní odmítnutí:
- Deklarace `NODE` není na GAL16V8 a GAL22V10 podporována (všechny makrobuňky jsou vázány na fyzické piny).
- Konstrukce `SEQUENCE`, `PRESENT`, `NEXT`, `IF`, `CONDITION`, `APPEND` nejsou podporovány a kompilátor je explicitně označí chybou s číslem řádku a sloupce.
- Grafická syntéza vybraného podgrafu odmítá čisté kombinační smyčky bez `DFF`, více než jeden globální hodinový signál, plovoucí vstupy a podgrafy přesahující pinové/režimové/PT limity cílového GALu.

---

## Model časování a stav ověření pojistek

- **Ideal Logic**: 0 ps delta zpoždění bez setup/hold kontrol.
- **Timing Simulation**: digitální aproximace podle datasheetů (GAL `-15` speed grade: `tPD = 15 ns`, `tCO = 10 ns`, `tSU = 12 ns`, `tW = 8 ns`, `tOE = 15 ns`; 74HCTxx: např. `74HCT00/08/32 = 10 ns`, `74HCT04 = 9 ns`, `74HCT86 = 12 ns`, `74HCT244 tPD/tOE = 11/14 ns`, `74HCT688 = 18 ns`). Kratší pulzy podléhají inerciální filtraci; porušení setup času nebo minimální šířky pulzu vyvolá varování. Simulátor není SPICE a nemodeluje analogové přechody, přeslechy ani teplotní drift.
- **Mapa pojistek (DŮLEŽITÉ)**: Geometrie a mapy pojistek (2194 pojistek u GAL16V8D, 5892 pojistek u GAL22V10D) jsou implementovány podle veřejných datasheetů Lattice jako **referenční/experimentální výstup**. Nejsou zatím ověřeny vůči WinCUPL ani fyzickému programátoru, a proto nejsou vydávány za certifikovaný produkční programovací soubor.

---

## Přehled skutečně ověřených funkcí (V1 + V2)

- Lexikální, syntaktická a sémantická analýza CUPL + Boolean SOP optimalizace.
- Fitter pro GAL16V8 (Simple / Complex / Registered) a GAL22V10 (asymetrické PT 8–16, `AR`/`SP`).
- Generování a parsování JEDEC včetně kontroly `C` checksumu a přímé simulace z načteného `.jed` souboru.
- Multi-čip event-driven 4-stavový simulátor (`0`, `1`, `Z`, `X`) pro více GALů, datově definované obvody `74HCT00/04/08/32/86/244/688` a grafická hradla (`AND`, `OR`, `NAND`, `NOR`, `XOR`, `NOT`, `DFF`).
- Výběr podgrafu schématu (`Shift+klik` / `Výběr bloku`), syntéza do `GAL16V8`/`GAL22V10` a oddělené vyhodnocení funkční a časové shody v záložce `Compare (V2)`.
- 7 funkčních ukázkových projektů (včetně paměťového dekodéru 6502 na 4 MHz, multi-čip laboratoře 74HCTxx + GAL a sítě hradel pro syntézu do GAL).
- Automatizované Vitest testy všech modulů jádra V1 i V2.

