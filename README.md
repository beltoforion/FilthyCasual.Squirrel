# Sciurus vulgaris – Bewegungsstudie

Interaktive WebGL-Studie eines europäischen Eichhörnchens in Seitenansicht. Das Tier folgt dem
Mauszeiger durch einen neutralgrauen Testraum: Es läuft, rennt, bremst, springt über eine Lücke,
klettert am Pfosten auf und kopfvoran ab, steigt über die Oberkante und trägt auf Wunsch eine
Haselnuss im Maul. Unter dem Fell liegt ein zusammenhängendes Skelett; der Schwanz ist eine
physikalisch nachschwingende Wirbelkette.

## Installieren

Fertige Pakete liegen unter [Releases](https://github.com/beltoforion/FilthyCasual.Squirrel/releases).
Sie enthalten die Schreibtischfassung: Das Eichhörnchen läuft über den Bildschirm, klettert an
Fenstern und holt sich Nüsse (siehe [Auf dem Schreibtisch](#auf-dem-schreibtisch)).

| System | Datei | So geht's |
| --- | --- | --- |
| Windows 10/11 | `FilthyCasual-Squirrel-Setup-<version>.exe` | Herunterladen und doppelklicken; installiert ohne Adminrechte und legt einen Startmenü-Eintrag an. Das Paket ist nicht signiert: Erscheint „Der Computer wurde durch Windows geschützt“, auf „Weitere Informationen“ und dann „Trotzdem ausführen“ klicken. |
| Linux Mint, Ubuntu, Debian | `filthycasual-squirrel_<version>_amd64.deb` | Herunterladen und doppelklicken (oder `sudo apt install ./filthycasual-squirrel_…deb`). Danach im Menü unter „FilthyCasual Squirrel“. |
| andere Linux-Systeme | `FilthyCasual-Squirrel-<version>.AppImage` | Herunterladen, ausführbar machen (`chmod +x`), starten. Unter Ubuntu 24.04 und Mint 22 vorher `sudo apt install libfuse2`. |

Beendet wird es über das Eichhörnchen-Symbol in der Leiste. Unter Linux braucht das Klettern an
Fenstern X11; unter Wayland läuft das Tier nur am Bildschirmrand.

Das Repository ist privat: Die Releases sieht nur, wer Zugang hat.

### Neue Version veröffentlichen

1. Version in `package.json` erhöhen (etwa `0.2.0`) und committen.
2. `git tag v0.2.0 && git push && git push --tags`

GitHub baut dann auf einem Linux- und einem Windows-Rechner, führt vorher die Tests aus und legt
das Release mit den drei Dateien an (`.github/workflows/pakete.yml`). Zum Ausprobieren ohne Release
eine Marke `probe-…` pushen; die Pakete liegen dann als Artefakte am Lauf. Lokal baut
`npm run dist:linux` die Linux-Pakete nach `dist/`; das Symbol erzeugt `node tools/render-icon.mjs`.

## Starten

Die Studie besteht aus ES-Modulen und lädt Shader und Farben als Dateien nach. Sie braucht deshalb
einen lokalen Webserver, aber keine Installation und keine Abhängigkeiten (nur die
Schreibtischfassung weiter unten braucht Electron):

```sh
node tools/serve.mjs        # oder: npm start
# danach http://127.0.0.1:5173/ im Browser öffnen
```

Jeder andere statische Server funktioniert ebenso (`python3 -m http.server`). Benötigt wird ein
Browser mit WebGL2.

## Bedienung

| Eingabe | Wirkung |
| --- | --- |
| Zeiger bewegen | Zielpunkt auf Boden, Pfosten oder Podest; nahe Ziele im ruhigen Lauf, ferne im Rennen. Liegt der Zeiger in der Luft, gilt der nächste erreichbare Halt (kleine Ringmarke). |
| Klick auf die Nuss | Hinlaufen, abbremsen, mit dem Maul aufnehmen; danach folgt das Tier wieder dem Zeiger |
| `1` `½` `¼` `⅒` oder Tasten `1`–`4`, Leertaste | Zeitlupe |
| „Skelett“ oder `S` | Fell aufhellen, Skelett und Pfotenkontakte zeigen (gefüllt = trägt Last, orange = umgedrehter Hinterfuß) |
| „Zum Start“ oder `R` | Tier und Nuss zurück in die Ausgangslage |

## Auf dem Schreibtisch

Die Desktop-App lädt das [neue Blender-Modell](blender/README.md) aus `assets/sciurus.bin`.
Im [Animationsvergleich](blender/Vergleich.mp4) läuft die frühere Fassung links, die neue rechts.
Der [Vergleich der Schwanzbewegung](blender/Balance.mp4) zeigt die Ausgleichsbewegung beim Bremsen, Wenden und Klettern.
Die Web-Studie behält ihre bisherige Geometrie.

Das Tier läuft am unteren Bildschirmrand entlang, klettert an den Seiten hinauf und bewegt
sich über die Fenster. Es will immer zum Mauszeiger und sucht sich den
Weg selbst – es springt an eine Fensterkante, klettert sie hoch, läuft über die Oberkante und
springt zum nächsten Fenster. Liegt der Zeiger mitten in einem Fenster, setzt es sich an die
nächstgelegene erreichbare Kante und schaut hin.

Lässt du die Maus ruhen, beschäftigt es sich selbst: Ab und zu fällt eine Haselnuss von oben
und bleibt auf einer Fensterkante oder am Boden liegen. Das Tier holt sie, trägt sie im Maul an
einen ruhigen Platz – bevorzugt auf ein Fenster –, setzt sich auf, hält sie mit den Vorderpfoten
und nagt sie in rund zehn Sekunden auf. Sobald du die Maus bewegst, steht es auf und kommt zu
dir; eine angefressene Nuss behält es dabei im Maul.

Über das Leistensymbol lässt sich ein [schwarzbraunes Eichhörnchen mit weißem Bauch](blender/Duo.mp4)
dazuholen. Beide schauen zum Zeiger und suchen getrennte Haltepunkte in seiner Nähe.
Im Stand zucken ihre Schwänze gelegentlich. Die beiden Tiere blinzeln und bewegen die
Ohren zu unterschiedlichen Zeiten.

Ruht die Maus, jagen sie sich. Das fliehende Tier sucht einen Zufluchtsort am Boden oder auf
einem Fenster und verschnauft dort. Beim Fangen wechseln die Rollen. Der neue Jäger lässt
dem anderen einen kurzen Vorsprung. Nach drei Wechseln machen beide Pause und suchen
zeitversetzt nach Nüssen. Bewegst du die Maus, kommen beide wieder zu dir.

```sh
npm install                 # einmalig: lädt Electron (rund 250 MB)
npm run desktop
```

Beenden über das Symbol in der Leiste oder mit Strg+C im Terminal. Die Ebene ist durchsichtig,
liegt über allen Fenstern und lässt Mausklicks durch.

Windows 11 steckt neue Leistensymbole zunächst in den Überlauf: Das Eichhörnchen sitzt dort
hinter dem Pfeil links neben der Uhr. Dauerhaft sichtbar wird es, indem man es von dort auf die
Leiste zieht oder unter *Einstellungen → Personalisierung → Taskleiste → Weitere Symbole in der
Taskleiste* einschaltet.

| Einstellung | Wirkung |
| --- | --- |
| Leistensymbol → „Ein/Zwei Eichhörnchen“ | wie viele Tiere unterwegs sind; zu zweit jagen sie sich bei ruhender Maus |
| Leistensymbol → „Erst nach 3 Minuten Untätigkeit“ | die Ebene bleibt verborgen, bis so lange weder Maus noch Tastatur angerührt wurden; bei der nächsten Eingabe verschwindet sie sofort wieder |
| Leistensymbol → „Gelände anzeigen“ | zeichnet die erkannten Kanten (grün begehbar, blau kletterbar) und die Sprünge ein |
| `SQUIRREL_SCALE=700 npm run desktop` | Größe: Bildschirmpixel je Meter (Vorgabe 600, das Tier ist dann ohne Schwanz etwa 130 Pixel lang) |
| `SQUIRREL_COUNT=2 npm run desktop` | Anzahl der Tiere für diesen Lauf, ohne das Gemerkte zu ändern (zum Ausprobieren) |
| `SQUIRREL_IDLE_ONLY=1 SQUIRREL_IDLE_AFTER=20 npm run desktop` | Untätigkeits-Modus mit eigener Schwelle in Sekunden (Vorgabe 180) |

Die beiden Menüpunkte werden gemerkt und gelten beim nächsten Start wieder; sie liegen in
`einstellungen.json` neben den übrigen Daten des Programms (unter Windows
`%APPDATA%\FilthyCasual Squirrel`, unter Linux `~/.config/FilthyCasual Squirrel`). Die
Umgebungsvariablen stechen das Gemerkte, ohne es zu überschreiben.

Die Untätigkeit liest Electron vom System ab. Unter Linux braucht das X11; unter Wayland bleibt
der Wert bei 0, dann schaltet sich der Modus mit einer Meldung wieder ab, statt die Tiere für
immer zu verbergen.

Was als Gelände zählt:

- Nur sichtbare Kanten. Wo ein weiter vorn liegendes Fenster eine Kante verdeckt, endet sie.
- Eine Oberkante braucht darüber Platz für das Tier; bei Fenstern, die bis an den oberen
  Bildschirmrand reichen, trägt sie deshalb nicht. Ihre Seitenkanten bleiben kletterbar.
- Von einer Seitenkante kommt das Tier über die Oberkante weiter oder indem es kopfvoran
  absteigt und sich am unteren Ende fallen lässt.
- Wird ein Fenster verschoben, fährt das Tier mit. Wird es geschlossen, minimiert oder unter ihm
  weggezogen, fällt das Tier auf die nächste Fläche darunter.

Grenzen des jetzigen Stands:

- Fenster werden unter Linux über X11 (`desktop/windows/x11.mjs`) und unter Windows über die
  Fensterfunktionen von Windows gelesen (`desktop/windows/win32.mjs`). Unter Wayland lässt das
  System fremde Fenster nicht auslesen. Die Windows-Fassung ist auf dem Bau-Rechner von GitHub
  und auf einem Schreibtisch mit Windows 11 geprüft (`tools/window-source-check.mjs`), dort aber
  nur mit zwei Bildschirmen ohne Skalierung; mit HiDPI-Skalierung ist sie ungeprüft.
- Mehrere Bildschirme gelten als eine Fläche mit gemeinsamem Boden; unterschiedlich hohe oder
  übereinander angeordnete Bildschirme sind nicht berücksichtigt.
- Abgesprungen wird nur von waagrechten Flächen; von einer Seitenkante lässt sich das Tier nur
  fallen, es springt von dort nicht zum nächsten Fenster.

Ohne Electron lässt sich das Verhalten im Browser ansehen: `npm start`, dann
`http://127.0.0.1:5173/desktop/overlay.html?terrain=1` – dort stehen nachgebaute Fenster, und der
Mauszeiger der Seite führt. Mit `&squirrels=2` lässt sich die Jagd ansehen, ohne sie auf den
eigenen Schreibtisch zu lassen.

## Aufbau

```
index.html                 schlanker Einstieg
styles/study.css           Oberfläche
desktop/                   Schreibtischfassung
  start.mjs                startet Electron mit den Einstellungen für den Grafiktreiber
  main.mjs                 Electron: durchsichtige Ebene, Mauszeiger, Fensterliste, Leistenmenü
  settings.mjs             gemerkte Menüeinstellungen (Anzahl, Untätigkeits-Modus)
  windows/                 Fensterquelle je Betriebssystem (X11, Windows)
  overlay.html, .js, .css  Seite der Ebene: Gastgeber → Simulation → Darstellung
  demoHost.js              Ersatz für Electron im Browser (nachgebaute Fenster)
assets/
  palette.json             Raum-, Licht- und Fellfarben
  fur.json                 Fell je Körperregion (Dichte, Länge, Anliegen, Nachschwingen)
  shaders/*.glsl           Raum, Haut, Fell
src/
  main.js                  verbindet Eingabe → Simulation → Darstellung
  assets.js                lädt Palette, Felltabelle und Shader
  core/                    Vektor- und Hilfsrechnung
  world/
    testRoom.js            Maße des Raums [m]
    terrain.js             begehbare Bahnen, Kantenrundung, Wegwahl; Gelände des Testraums
    desktopTerrain.js      Gelände aus Bildschirmrand und Fenstern, Sprünge dazwischen
  input/pointerTarget.js   Zeiger → Zielpunkt, Klick auf die Nuss
  simulation/
    squirrelSimulation.js  Wegwahl, Tempo, Zusammenspiel der Teile
    skeleton/
      skeletonDefinition.js  Knochenlängen, Gelenklagen, Gelenkgrenzen
      spineSolver.js         Wirbelsäule fester Länge zwischen den Gürteln
      limbSolver.js          dreigliedrige Läufe (Pantograph-Annahme) mit Grenzen
      poseBuilder.js         Gelenkpunkte im Raum, Gieren bei Wenden
    locomotion/
      gaits.js               Kennwerte der Gangarten, Geschwindigkeitsgrenzen, Rumpfhaltung
      pathLocomotion.js      Rumpfführung entlang der Bahn, Pfotenplanung, Anhalten
      foot.js                Pfote: Stütz, Schwung, Flug
      turnManeuver.js        Wende am Boden, auf der Kante, am Stamm
      jumpManeuver.js        Ducken, Abdruck, Wurfparabel, Landung; Klammersprung und Fall
    tail/
      tailPostures.js        aktive Grundhaltungen
      tailPhysics.js         Trägheit, Schwerkraft, Dämpfung, Biegegrenze, Kontakte
    head/headControl.js      Blickstabilisierung, Kiefer, Ohren
    nut/nutInteraction.js    Nuss (liegen, fallen, tragen) und Aufnehmen mit dem Maul
    nut/eatManeuver.js       Aufsetzen, Nuss mit den Vorderpfoten halten, Nagen
    behaviour/foraging.js    Eigenleben auf dem Schreibtisch: Nuss holen, wegtragen, fressen
    behaviour/chase.js       zu zweit: jagen, fliehen, Rollentausch bei Berührung
  render/
    camera.js, gl.js, sceneRenderer.js, roomRenderer.js, studyOverlay.js
    squirrel/
      bodyShape.js           Körperform als Querschnitte entlang des Skeletts
      skeletonFrames.js      Pose → Rahmen der Knochen
      coat.js                Fellzeichnung
      geometryBuilder.js     Hautnetz und Fellsträhnen
      squirrelRenderer.js    Zeichnen
tools/                     Webserver und Aufnahme der Prüfsequenzen
tests/                     Prüfungen der Simulation (node --test)
```

Die Simulation kennt weder Bildschirm noch Renderer. Sie erhält nur das Bewegungsziel und liefert
`pose` (Gelenkpunkte), `tail.frames` (Schwanzkette) und `nut`; der Renderer zeichnet diesen Zustand.

### Wo man was einstellt

| Größe | Datei | Konstante |
| --- | --- | --- |
| Knochenlängen, Gelenkgrenzen | `simulation/skeleton/skeletonDefinition.js` | `SEGMENT_LENGTH_M`, `JOINT_LIMITS_RAD` |
| Schrittlänge, Stützanteil, Takt je Gangart | `simulation/locomotion/gaits.js` | `creep`, `hop`, `bound`, `climbUp`, `climbDown` |
| Höchstgeschwindigkeiten, Rumpfhöhe | `simulation/locomotion/gaits.js` | `SPEED_LIMIT`, `POSTURE` |
| Beschleunigung, Bremsen, Laufen/Rennen-Schwelle | `simulation/squirrelSimulation.js` | `MOTION` |
| Sprung | `simulation/locomotion/jumpManeuver.js` | `JUMP` |
| Wende | `simulation/locomotion/turnManeuver.js` | `TURN` |
| Schwanzdämpfung, Biegegrenze, Schwerkraftanteil | `simulation/tail/tailPhysics.js` | `TAIL_PHYSICS` |
| Ausgleichsbewegung der Desktop-Tiere | `simulation/tail/tailBalance.js` | `TailBalance.update` |
| Schwanzhaltungen | `simulation/tail/tailPostures.js` | `POSTURE_ANGLE_DEG` |
| Kopfhaltung, Kiefer | `simulation/head/headControl.js` | `HEAD_CONTROL` |
| Nussaufnahme | `simulation/nut/nutInteraction.js` | `NUT_PICKUP` |
| Raummaße | `world/testRoom.js` | `POST`, `PODESTS`, `NUT_HOME` |
| Schreibtisch: Sprungweite, nötiger Platz, Mindestlängen der Kanten | `world/desktopTerrain.js` | `DESKTOP` |
| Schreibtisch: Wartezeit, Abstand der Nüsse, Fressplatz | `simulation/behaviour/foraging.js` | `FORAGING` |
| Jagd: Berührungsabstand, Atempause, Wechsel je Runde | `simulation/behaviour/chase.js` | `CHASE` |
| Sitzhaltung und Nagen | `simulation/nut/eatManeuver.js` | `EATING` |

Längen stehen in Metern, Zeiten in Sekunden, Winkel in Radiant, Geschwindigkeiten in m/s.

## Prüfen

```sh
npm test                                   # Eigenschaften der Simulation, auch auf dem Schreibtisch
node tools/capture.mjs --out captures      # Prüfsequenzen als Bildtafeln + Messwerte
node tools/capture.mjs --list              # Sequenzen und Zeitfenster anzeigen
node tools/snapshot.mjs --sequence pfosten --times 4.8,5.0 --skeleton
node tools/desktop-capture.mjs captures/schreibtisch probe '{"windows":[{"id":"a","x":520,"y":230,"width":560,"height":520}],"events":[{"t":0.05,"cursor":[800,150]}],"times":[1.9,2.1,3.0,4.2]}'
```

`npm test` vergleicht außerdem die Bewegung im Testraum mit einer festgeschriebenen Referenz
(`tests/studie-referenz.json`). So fällt auf, wenn eine Änderung für die Schreibtischfassung die
Studie verschiebt.

`capture.mjs` startet Chrome ohne Fenster (Pfad notfalls über `CHROME_PATH`), spielt die Sequenzen
aus `tools/sequences.mjs` mit fester Schrittweite ab und schreibt Bildtafeln in Echtzeit-Abstand und
Zeitlupe sowie `messwerte.json` (Griffpunkt-Drift, überstreckte Läufe, Schwanzbiegung, Nussgriff).
Für die Tafeln wird ImageMagick (`montage`) gebraucht. Ist der Pfad des temporären Ordners sehr lang,
startet Chrome nicht; dann `TMPDIR` auf einen kurzen Pfad setzen.

## Referenzen

Anatomie und Kennwerte:

- Čanády, A. et al.: Körpermaße von *Sciurus vulgaris* (Kopf-Rumpf-Länge, Schwanz, Hinterfuß, Ohr).
  Eur. J. Ecol. – https://journals.ku.edu/EuroJEcol/article/view/11587
- Thorington, R. W. (1972): Proportions and allometry in the gray squirrel (Langknochen,
  Wirbelsäulenabschnitte; hier mit Faktor 0,85 übertragen). – https://archive.org/details/biostor-143491
- Pander & d’Alton (1821): Die vergleichende Osteologie, Tafel *Sciurus vulgaris* (Skelett, lateral).
- Fischer, M. S. et al. (2002): Basic limb kinematics of small therian mammals. J. Exp. Biol. 205
  (dreigliedrige Läufe, Rolle des Schulterblatts).
- Schilling, N. & Hackert, R. (2006): Sagittal spine movements of small therian mammals during
  asymmetrical gaits. J. Exp. Biol. 209.
- Schmidt, A. & Fischer, M. S. (2011): The kinematic consequences of locomotion on sloped arboreal
  substrates in a generalized (*Rattus*) and a specialized (*Sciurus vulgaris*) rodent. J. Exp. Biol. 214
  (Hinterlauf am 60° steilen Ast, aus den Diagrammen abgelesen: Knie etwa 50° beim Aufsetzen und
  110° im Abdruck, die Ferse setzt nicht auf; aus den Segmentwinkeln errechnet liegt die Hüfte rund
  7 cm über der Fläche). – https://doi.org/10.1242/jeb.051086
- Jenkins, F. A. & McClearn, D. (1984): Mechanisms of hind foot reversal in climbing mammals. J. Morphol. 182.
- Boulinguez-Ambroise, G. et al. (2023), Lee, S. D. et al. (2025), Hunt, N. H. et al. (2021):
  Absprung, Flug und Landung bei Baumhörnchen.
- Fukushima, T. et al. (2021): Masse und Trägheit des Schwanzes.
- Cox, P. G. & Watson, P. J. (2023): Kieferöffnung des Eichhörnchens; Ercisli, S. et al. (2011): Maße der Haselnuss.

Bewegungsaufnahmen derselben Art (Wikimedia Commons, Einzelbilder ausgewertet für Schrittfolge,
Timing, Rumpf- und Schwanzhaltung):

- „Squirrel, snow and nut“ (Jerzystrzelecki, CC BY-SA 4.0) – langsames paarweises Hüpfen, Wende
- „LJUBLJANA Krajinski park Tivoli … Sciurus vulgaris“ (NaIzletuSi, CC BY 3.0) – Sprunglauf, Stopp,
  Stammwende, Abstieg
- „The Great Walnut Disaster“, „Belinda“, „Caroline“ (Peter Trimming, CC BY 2.0) – Absprung,
  Kantenüberstieg, Nussaufnahme und Tragen
- „Red Squirrel (Sciurus vulgaris)“ (gails_pictures, CC BY 2.0) – Klettern, Wende und Abstieg am Stamm
- Fotos von hedera.baltica (CC BY-SA 2.0) und HLI-Photography (CC0): gestreckter Sprung, Abstieg
  kopfvoran mit umgedrehten Hinterfüßen, Tragen einer Nuss
- Haltung der Hinterläufe am Stamm, Profilfotos: „Baden-Baden-Sciurus vulgaris-Eichhoernchen-2015-gje“
  (Gerd Eichmann, CC BY 4.0), „Sciurus vulgaris (15006148660)“, „(15169795516)“ und „(15192811885)“
  (Donald Hobern, CC BY 2.0), „Orava (Sciurus vulgaris)“ (kallerna, CC BY-SA 3.0) – Hocke am Stamm:
  Keule zwischen Rücken und Rinde, Knie kopfwärts, Sohle unter der Keule an der Rinde, Zehen nach oben;
  „Red Squirrel climbing down a tree“ (Evas-naturfotografie, CC BY-SA 4.0) und „Sciurus vulgaris
  climbing down tree in Burabay National Park“ (Khankeldi Zhalilkhan, CC BY 4.0) – Abstieg kopfvoran:
  Hinterläufe nach hinten gestreckt, Füße umgedreht neben dem Schwanzansatz

Die daraus abgeleiteten Annahmen stehen als Kommentare an den jeweiligen Berechnungen.
