# Vierfeld – Psi-Selbsttest

Offline-fähige Web-App (PWA): vier Farbfelder, genau 1000 Durchgänge pro Session, vorab registrierter Plan, saubere Statistik.

## Auf das Handy bringen (einmalig, kostenlos über GitHub Pages)

Die App braucht einmal eine https-Adresse. Danach läuft sie offline.

1. Auf [github.com](https://github.com) ein Konto anlegen (falls noch nicht vorhanden).
2. Oben rechts **+ → New repository**, Name z. B. `vierfeld`, **Public**, dann **Create repository**.
3. Auf der Repository-Seite **„uploading an existing file“** anklicken und den **Inhalt** dieses Ordners hineinziehen: `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest` und den Ordner `icons`. Dann **Commit changes**.
4. **Settings → Pages**: unter „Branch“ `main` und `/ (root)` wählen, **Save**.
5. Nach ca. 1 Minute ist die App erreichbar unter `https://<dein-name>.github.io/vierfeld/`.

Hinweis: Ein öffentliches Repository enthält nur den App-Code. Deine Testdaten liegen ausschließlich auf deinem Handy und werden nie hochgeladen.

### Auf dem Startbildschirm installieren
- **Android (Chrome):** Seite öffnen → Menü ⋮ → **„App installieren“** bzw. „Zum Startbildschirm hinzufügen“.
- **iPhone (Safari):** Seite öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“**.

Danach einmal mit Internet öffnen. Ab dann funktioniert sie auch im Flugmodus.

## Daten
- Alle Daten liegen lokal im Browser bzw. in der installierten App (localStorage). Platz für etwa 100 Sessions; die App warnt, bevor es knapp wird.
- **Regelmäßig im Tab „Daten“ eine JSON-Sicherung exportieren.** Wird die App deinstalliert oder werden die Browserdaten gelöscht, sind die Daten sonst weg.
- Die JSON-Sicherung lässt sich auf einem anderen Gerät wieder importieren.
- Wichtig: Die installierte App auf dem iPhone und Safari haben **getrennte** Speicher. Immer dieselbe nutzen.

## Studiendesign
- **Plan vorab:** Anzahl Sessions und Entscheidungskriterium (3σ oder 2σ) werden vor dem ersten Durchgang festgelegt und danach gesperrt.
- **Session:** genau 1000 Durchgänge, pausierbar, nicht löschbar, nicht neu startbar. Es gibt immer nur eine offene Session.
- **Modus pro Durchgang zufällig und verdeckt**, je Session genau 500/500:
  - *vorher:* Ziel wird vor dem Klick gezogen. Der Hash `SHA-256(sessionId|index|ziel|salt)` (die ersten 64 Bit) wird gespeichert, bevor geklickt werden kann. Das gilt auch über einen Neustart der App hinweg.
  - *nachher:* Ziel wird erst nach dem Klick gezogen.
- Zufall: `crypto.getRandomValues` (kryptografischer Zufallsgenerator des Browsers), unverzerrt.
- **Haupttest:** Gesamttrefferquote über alle Durchgänge gegen 25 %, zweiseitig.
- **Explorativ:** Unterschied der Modi, linearer Trend der Session-Quoten.

## Statistik
- z = (Treffer − n·0,25) / √(n·0,25·0,75); p zweiseitig.
- 1 Session (n = 1000): 1σ = ±1,37 Prozentpunkte. 10 Sessions: 1σ = ±0,43 Prozentpunkte.
- Tab **Kontrolle:** Der PC spielt mit demselben Generator. Die Monte-Carlo-Simulation zeigt, wie oft reiner Zufall deine Ergebnisse erreicht. Der Generator-Check ist ein Chi²-Test über 100.000 Ziehungen.

## Updates
Nach Änderungen an der App in `sw.js` die Zeile `const VERSION = 'vierfeld-v1'` hochzählen (v2, v3, …) und die Dateien neu hochladen. Die App übernimmt das Update beim übernächsten Start.

## Später als „echte“ App
Der Code lässt sich mit [PWABuilder](https://www.pwabuilder.com) (Android, ohne Programmierung) oder Capacitor als Store-App verpacken. Für iOS braucht man einen Mac und ein Apple-Entwicklerkonto.
