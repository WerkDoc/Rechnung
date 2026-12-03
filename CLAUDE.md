# WerkDoc – Projektnotizen für Claude

## Kommunikation
- **Immer auf Deutsch antworten** (im Chat), per „du“.
- Vor größeren Umbauten erst den Plan erklären, dann umsetzen.

## Feste Regeln
- **Immer vom aktuellen Stand aus arbeiten.** Vor Änderungen `git fetch` + `git status` / `git log` prüfen. Nie mit einer alten lokalen Kopie arbeiten – das hat **zweimal** die ganze Rechnungs-Anbindung überschrieben (Commit „New Layout“, 06.11.2026, und die Web-Uploads „Add files via upload“ vom 10.11.2026). Beide Male per 3-Wege-Merge zurückgeholt (Basis b2c1e21).
  → Wenn auf GitHub neue „Add files via upload“-Commits liegen: prüfen, ob die Teile unten noch drin sind, bevor weitergearbeitet wird.
  → Ein drittes Mal am 13.11.2026 (Uploads v69 aus dem Claude-Chat, a927061/9fb6222/0d25617) – per 3-Wege-Merge in PR #1 zurückgeholt.
- **Zweiter Claude (Chat/Artifact) arbeitet seit 13.11.2026 direkt im Repo:** holt vorher den aktuellen Stand, arbeitet auf einem eigenen Branch und öffnet einen **Pull Request** – kein Datei-Upload mehr, kein direkter Push auf `main`. Offene PRs vor eigenen Änderungen an denselben Dateien prüfen (`gh api repos/WerkDoc/rechnung/pulls`).
- **Git:** Vor jedem größeren Schritt lokal committen. **Nur pushen, wenn der Nutzer es ausdrücklich sagt** (sonst pusht er selbst über GitHub Desktop). Seit 12.11.2026 kann Claude per GitHub CLI pushen (Konto `WerkDoc`, Anmeldehilfe in `~/.gitconfig` nur für github.com). (WerkDoc läuft nicht auf Netlify, daher kein Branch „entwicklung“ – das gilt nur für die Website.)
- Git liegt nur in GitHub Desktop:
  `(Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop\app-*\resources\app\git\cmd\git.exe" | Select-Object -Last 1).FullName`
- `rechnung-vorlage.pdf` enthält echte Kundendaten → steht in `.gitignore`, nie committen.
- `wb_website_zugang_erzeugen` **nicht ohne Grund ausführen** – erzeugt einen neuen Website-Key und macht den alten (Secret `WERKDOC_WEBSITE_KEY` im Website-Supabase) ungültig.
- Kleinunternehmer nach §19 UStG. Rechnungstexte in **du-Form**.

## Was bei Design-Änderungen erhalten bleiben MUSS
Diese Teile in `src/legacy/app.js` dürfen bei Layout-/Design-Umbauten nicht verloren gehen:
- **Nummernvergabe** über den gemeinsamen Cloud-Zähler: `reserveNr()` → RPC `wb_naechste_nr` (Fallback lokal nur bei PGRST202 bzw. offline als Entwurf). Format `RE-030/2026`, `AN-…`, `KV-…`; Einstellung „Rechnungen {Jahr} starten bei“ (`reStart`/`reStartYear`).
- **Löschsperre:** `docLocked(r)` – Rechnungen mit Nummer sind nicht löschbar (auch nicht per Mehrfachauswahl). Korrektur nur per Storno + neue Rechnung.
- **Gemeinsames Rechnungs-Modul** `src/legacy/rechnungPdf.js` (siehe unten): `import { zeichneRechnung, belegDaten, belegSummen, empfaengerZeilen, … }`; `calc()` nutzt `belegSummen`; `neutralDaten(r)` / `belegFuerPdf(r)`; `PDF_SCHRIFT` + `SCHRIFT_P` (Open Sans aus `src/assets/openSans.js`).
- **Layout „Neutral“ = nur das Modul:** `layOf(r)` – Website-Rechnungen (`websiteAuftrag`/`quelle:"website"`) immer „Neutral“. `buildPdfDoc` zeichnet dann ausschließlich mit `zeichneRechnung` (kein Stempel, keine Zusätze).
- **Vorschau = echtes PDF:** `paperBox(r)` → `pdfBox(r)` → `zeichnePdfVorschau()` rendert das jsPDF-Ergebnis mit **pdf.js** (`pdfjs-dist@3.11.174`, `isEvalSupported:false`) als Canvas. Kein HTML-Nachbau des Layouts „Neutral“ mehr. CSS `.pdfprev`.
- **Anschrift fest im Beleg:** Beim Erstellen (`finish(make)`) werden `empfaenger` (Zeilen) und `kundenNr` in die Rechnung geschrieben. Anzeige/PDF lesen **nie** neu aus dem Kundenstamm (`docParts`, `belegFuerPdf`) – nur Entwürfe und alte Belege ohne `empfaenger` fallen darauf zurück.
- **GiroCode:** `qrMatrix()` mit `qrcode-generator`; ob er erscheint, entscheidet `belegDaten` (nur offene Rechnungen mit Nummer). Firmenfeld **Kontoinhaber** (`cKInh`).
- **Garantie-Muster:** Ersatzteil-Positionen bekommen „inkl. Ersatzteil, Einbau & Funktionstest · [Garantie]*“ + IMEI; Garantie aus Teil (`tGar`) → Firma (`cGar`) → `GARANTIE_STANDARD`; Fußnote unter der Tabelle.
- **Gastmodus (v74):** Flag `wb-guest` → eigener Speicher `repairmobile-werkbank-gast` (`LS_KEY`), `sbClient()` wirft im Gastmodus, `authBoot()` läuft nicht. Gastdaten dürfen nie ins echte Konto (kein „adopt“) – beim Beenden/Registrieren `guestWipe()`.
- **Testrechnungen (02.12.2026):** `isTest(r)` (Feld `test:true`, nur Typ Rechnung), eigener Nummernkreis `nrKind()` → „test“ → `TE-001/2026` (Cloud-Zähler `wb_naechste_nr('test',…)`, nur Konto `info@repair-mobile.de` = `TEST_KONTO`, `testErlaubt()`). Schalter `#eTest` im Editor. Nicht gesperrt (`docLocked`), löschbar; zählen nirgends mit (`echteRe` in Übersicht, CSV/DATEV, Exporte, RE-Nummernvergabe), Liste: eigener Filter „Tests“, Abzeichen `.testb`. PDF: `testStempel()` (Wasserzeichen) + kein GiroCode; Vorschau immer als echtes PDF. SQL: Schutz-Trigger lässt `test`-Rechnungen löschen, entfernt aber `test` aus echten Rechnungen; Website-Nummernvergabe ignoriert Tests.
- CSS in `src/styles.css`: `@font-face "Open Sans RM"`, `.pdfprev`, `.pcard textarea.pd`.

## Gemeinsames Rechnungs-Modul (EINE Datei für WerkDoc und Website)
- `src/legacy/rechnungPdf.js` gibt es **nur hier**. Die Website-Edge-Function `rechnung-senden` importiert genau diese Datei von GitHub, festgenagelt auf einen Commit:
  `https://raw.githubusercontent.com/WerkDoc/Rechnung/<commit>/src/legacy/rechnungPdf.js`
- **Nach jeder Änderung am Modul:** WerkDoc committen → Nutzer pusht → Commit-Hash in `RepairMobile-Website/supabase/functions/rechnung-senden/index.ts` eintragen → Function neu deployen.
- Ablauf auf beiden Seiten: `zeichneRechnung(doc, belegDaten(r, { firma, logo, schrift, qr }))`, r = der gespeicherte Datensatz.
- `belegDaten` entscheidet alle Texte: du-Form („Deine Kundennummer“, „Dein Ansprechpartner“, „Danke für deinen Auftrag …“), Zahlungshinweis `zahlungsText()` – **entweder** „Betrag dankend erhalten am …“ (bezahlt) **oder** „Bitte bezahle … bis …“ + GiroCode (offen), storniert: „Diese Rechnung wurde storniert.“ Alte Notizen „Bitte bezahle …“ werden ausgeblendet.

## Verbindung zur Website
- Website-Repo: `C:\Users\ElexS\Documents\RepairMobile-Website\RepairMobile-Website` (eigene CLAUDE.md, arbeitet auf Branch `entwicklung`).
- WerkDoc-Supabase: Projekt `zalniuqiberpnzgbbufk` (anderes Konto als die Website). Daten in `wb_records(user_id, coll, id, data jsonb, deleted, …)`, coll ∈ kunden, auftraege, rechnungen, teile, ausgaben, firma.
- `supabase/werkdoc-rechnungen.sql`: Zähler `wb_nummern` / `wb_nr_ziehen` / `wb_naechste_nr`, Schutz-Trigger `wb_rechnung_schutz` (schützt auch `empfaenger`, `kundenNr`), Website-Funktionen `wb_website_rechnung`, `wb_website_versendet`, `wb_website_status`, `wb_website_bezahlt` (Zugriff nur mit Website-Key).
- `wb_website_rechnung`: Website hat Vorrang – Name/Anschrift aus dem Auftrag werden in der Rechnung festgeschrieben **und** im Kundenstamm aktualisiert (Kunde per E-Mail gefunden; fehlt eine feste Kundennummer, wird die angezeigte festgeschrieben). Gibt den gespeicherten Beleg als `rechnung` zurück – daraus zeichnet die Website ihr PDF.

## Lokal testen
- `npx vite --port 5180` im Ordner `Rechnung`.
- Testmodus ohne Anmeldung: temporäre Kopie von `index.html` mit `<script>window.claude={use:()=>Promise.reject()}</script>` im `<head>` anlegen → Button „Ohne Anmeldung testen“. Datei danach wieder löschen.
- Build-Check: `npx vite build --outDir <Scratchpad>` (nicht ins Repo bauen).
- SQL lokal prüfen: PGlite im Scratchpad (pgcrypto per `sha256()`-Ersatz; `raise … using errcode` bringt PGlite zum Absturz).

## Aktueller Stand (02.12.2026)
- `main` = v75 (1-Tipp-Brücke Ausgabe → Kundenrechnung-Entwurf) + PR #9.
- v76 (03.12.2026, Branch `claude/relaxed-sagan-s28dht`, PR offen): Speicher-/Stabilitäts-Audit, `rechnungPdf.js` unberührt. pdf.js-Dokumente werden nach dem Zeichnen zerstört (vorher blieb pro Vorschau ein Web-Worker hängen), `pdfVorschauFrei()` bricht laufende Vorschauen ab und gibt Canvases frei; OCR/Belege/Logo/Unterschrift geben Canvases frei; Sync mit In-Flight-Schutz (`cloudPush`/`cloudPull`/`cloudSyncNow`, `cloudStop`/`cloudLive`), Live-Änderungen gebündelt (`remoteFlush`); Suche entprellt (`renderSoon`); „Speicher voll“-Hinweis (`speicherVoll`) statt stillem Verwerfen. `APP_VER` + Cache-Name in `public/sw.js` bei jeder Version hochzählen.
- PR #9: Im Modul darf der Gruß bis 266 mm reichen (`GRUSS_MAX`) und rückt bei Platzmangel näher an den Text (mind. 5 mm), statt allein auf Seite 2 zu rutschen (passierte bei offenen Rechnungen mit GiroCode). Vorschlagstext „Hinweis auf Rechnungen“ ohne feste Garantiedauer (widersprach der Garantie je Position).
- Website-Function `rechnung-senden` lädt das Modul von Commit **`51cc250`**, ist deployt und live. Vom Nutzer geprüft: offene Rechnung = 1 Seite.
- Erledigt (sichtbar an RE-037/2026): Nummern mit Jahreszahl ab 030, Kontoinhaber eingetragen, Anbindung an die Website läuft.
- Nutzer leert den Textbaustein „Hinweis auf Rechnungen“ in den Einstellungen. RE-037 behält ihn (Notiz ist nach Nummernvergabe geschützt).
- PRs immer mit **Merge-Commit** mergen (nicht Squash), sonst verschwindet der Commit, auf den die Website zeigt.

## Speicher- & Performance-Regeln (bei jedem neuen Feature einhalten)
- **PDFs & Bilder:** Jede neu erzeugte `pdf.js`-Instanz mit `.destroy()` beenden, laufende Render-Tasks abbrechen, temporäre `<canvas>`-Elemente nach Nutzung auf `width = 0; height = 0` setzen und alle `URL.createObjectURL(...)` sofort nach Gebrauch mit `URL.revokeObjectURL(...)` freigeeben.
- **Kamera, Mikrofon & Timer:** Streams (`track.stop()`), `requestAnimationFrame` und `setInterval` beim Schließen eines Modals oder beim Wechsel in den Hintergrund (`visibilitychange`) sofort stoppen.
- **Event-Listener:** Keine doppelten `window`- oder `document`-Listener beim erneuten Öffnen von Ansichten registrieren; Listener beim Schließen sauber entfernen.
- **Animationen:** Übergänge und Modals ausschließlich mit GPU-freundlichen Properties (`transform`, `opacity`) animieren (kein `top`, `left`, `height`, `width` oder `transition: all`) und keinen `backdrop-filter: blur()` auf bewegten Flächen einsetzen.
