# Entwurf für Putzis Portalreisen und Dateiabholung mit Codex und Claude

Das Eichhörnchen heißt **Putzi**. Diesen Auftrag soll man Putzi auf dem Laptop über Codex oder Claude geben können:

> Sag Putzi es soll auf meinem rechner zu haus im github folder auf dem desktop die Präsentation über die Produktivitätsmetriken zusammen packen und mir bringen

Putzi reist durch ein Portal zum Heim-PC, packt dort die Präsentation zusammen und bringt sie als ZIP-Datei im Maul auf den Laptop zurück. Beide Rechner führen die Schreibtisch-App aus und dürfen in verschiedenen Netzwerken stehen.

**Putzi kann pro Reise höchstens eine Datei im Maul zurückbringen.** Die gepackte Präsentation zählt als eine Datei, auch wenn das ZIP mehrere Folien, Bilder und Videos enthält. Sollen zwei Dateien einzeln ankommen, macht Putzi zwei Reisen.

## Die Reise aus Sicht des Benutzers

1. Über das Leistensymbol koppelt der Benutzer die beiden Apps einmalig. Am Heim-PC gibt er den GitHub-Ordner auf seinem Desktop zur Abholung frei, am Laptop wählt er einen Zielordner. Der Heim-PC kann danach unbeaufsichtigt bleiben.
2. Der Chat ordnet „mein Rechner zu Haus“ dem gekoppelten Heim-PC zu. Dessen App sucht innerhalb der genannten Freigabe nach Präsentationen. Sie berücksichtigt Datei- und Ordnernamen sowie lokal lesbare Präsentationstitel und Folientexte. So kann auch eine Datei namens `Vortrag.pptx` passen. Kommen mehrere Vorträge infrage, nennt der Chat Titel und relative Ordner zur Auswahl.
3. Sobald die App auf dem Heim-PC den ausgewählten Fund und den Besuch bestätigt, öffnet sich auf dem Laptop ein Portal. Putzi läuft hin, springt hinein und verschwindet beim Durchqueren Stück für Stück, mit der Schwanzspitze zuletzt. Auf dem Heim-PC tritt Putzi aus dem passenden Portal.
4. Die App auf dem Heim-PC erstellt das ZIP. Eine eigenständige Foliendatei kommt als Ganzes hinein. Bei einer Präsentation aus mehreren Dateien gehören auch die zugehörigen lokalen Bilder, Videos und Stylesheets mit ihren relativen Pfaden hinein. Ist innerhalb eines gemischten Repositorys unklar, welche Dateien dazugehören, fragt der Chat gezielt nach dem Präsentationsordner.
5. Auf dem Heim-PC nimmt Putzi die fertige ZIP-Datei ins Maul. Sie ist als kleines Dateisymbol mit Reißverschluss und der Aufschrift „ZIP“ zu erkennen. Putzi trägt sie ins Portal, während die App das Archiv überträgt. Sobald das ZIP vollständig im Zielordner liegt, steigt Putzi auf dem Laptop mit derselben ZIP-Datei im Maul aus dem Portal. Über „Datei anzeigen“ im Leistensymbol-Menü lässt sich das Paket öffnen oder im Zielordner finden.

## Putzi ruft vom Heim-PC an

Sobald Putzi auf dem besuchten Rechner aus dem Portal tritt, erscheint auf dem Desktop des Auftraggebers ein kleines Bild-im-Bild-Fenster. Beim Beispielauftrag ruft Putzi also vom Heim-PC auf dem Laptop an. Oben sieht man Putzi in Nahaufnahme mit Headset und Mikrofonbügel. Direkt unter dem Bild steht Putzis aktuelle Textmeldung. Das Fenster bleibt auch über anderen Anwendungen sichtbar und lässt den Tastaturfokus beim Benutzer.

Der Anruf öffnet sich automatisch mit „Bin auf deinem Heim-PC angekommen!“ Bei jedem wichtigen Schritt wechselt der Text im selben Fenster. Für den Präsentationsauftrag könnte Putzi Folgendes melden:

| Ereignis | Text unter Putzis Bild |
| --- | --- |
| Die App beginnt, das ZIP zu erstellen. | „Ich packe die Präsentation über die Produktivitätsmetriken zusammen.“ |
| Das ZIP ist fertig und die Übertragung beginnt. | „Das ZIP ist fertig. Ich bring’s dir rüber!“ |
| Putzi tritt mit der vollständig übertragenen ZIP-Datei aus dem Portal. | „Wieder da! Hier ist deine Präsentation als ZIP.“ |
| Die Verbindung bricht während der Reise ab. | „Die Verbindung zum Heim-PC ist abgebrochen.“ |

Die App auf dem Laptop zeichnet das Headset-Porträt lokal und aktualisiert den Text aus den Ereignissen des laufenden Auftrags. So funktioniert der Anruf auch bei geschlossenem Chat. Der Benutzer kann das Fenster schließen, während Putzi weiterarbeitet.

## Wie die Rechner einander erreichen

Beide Rechner treten demselben privaten Tailscale-Netz bei. Beim Koppeln genügt der Gerätename, etwa `heim-pc`, zusammen mit einem von der App festgelegten Port. MagicDNS löst den Namen in die private VPN-Adresse auf. Tailscale vermittelt die aktuellen Verbindungsdaten und kann verschlüsselte Pakete über ein Relay weiterleiten, wenn der direkte Weg scheitert. Für zwei private Rechner reicht der Personal-Tarif. [MagicDNS](https://tailscale.com/docs/features/magicdns) · [Verbindungsarten](https://tailscale.com/docs/reference/connection-types) · [Tarife](https://tailscale.com/pricing)

Der vorgeschlagene Dateidienst lauscht an der Tailscale-Adresse. Die Apps bestätigen die Kopplung auf beiden Geräten und merken sich die Identität der Gegenstelle. Der Quellrechner begrenzt Suche und Lesen auf seinen freigegebenen Ordner, auch bei symbolischen Links. Eine Auswahl verweist auf eine von der App ausgegebene Datei-ID. Der Zielrechner legt eine neue Kopie an und erhält bei Namenskonflikten beide Dateien.

## Eine Werkzeugschnittstelle für Codex und Claude

Für die erste Fassung sind Codex CLI und Claude Code als gleichwertige lokale Clients vorgesehen. Beide unterstützen das Model Context Protocol (MCP) über die Standardein- und -ausgabe eines lokalen Prozesses. Jeder Client startet denselben mitgelieferten MCP-Helfer. Dieser spricht über eine lokale, auf das Benutzerkonto beschränkte Verbindung mit der laufenden Schreibtisch-App. Der Benutzer arbeitet in seinem angemeldeten Client mit dessen Nutzungslimits. Das Eichhörnchen benötigt dafür keinen eigenen Modell-API-Schlüssel. [Codex und MCP](https://developers.openai.com/codex/mcp) · [Claude Code und MCP](https://code.claude.com/docs/en/mcp)

| Vorgeschlagenes Werkzeug | Wirkung |
| --- | --- |
| `liste_geraete()` | Liefert gekoppelte Rechner mit Namen und Erreichbarkeit. |
| `suche_dateien(geraet, filter, sortierung)` | Sucht nach Thema oder Dateimerkmalen in der benannten Freigabe. Liefert Treffer-ID, Titel, relativen Pfad und Änderungsdatum für einzelne Dateien oder Präsentationen. |
| `hole_datei(geraet, datei_id)` | Startet eine Abholung und liefert sofort die Auftrags-ID, auch bei großen Dateien. |
| `hole_paket(geraet, treffer_id)` | Startet eine Reise für die ausgewählte Präsentation und liefert die Auftrags-ID. Der Heim-PC prüft alle Paketbestandteile gegen die Freigabe, erstellt das ZIP und meldet etwaige fehlende Bestandteile. |
| `reise_status(auftrag_id)` | Meldet, wo das Tier ist, ob der Transfer läuft und ob die Kopie angekommen ist. |
| `gehe_zu(ziel)` | Schickt das Tier auch ohne Datei zu einem erreichbaren Ziel auf dem Schreibtisch. |

Der jeweilige Chat erhält die für den Auftrag nötigen Metadaten. Die Dateiinhalte fließen zwischen den beiden Apps. Auf dem besuchten Rechner genügt die laufende App mit Tailscale. Bedienen beide Clients dasselbe Tier, verwaltet die App den laufenden Auftrag und meldet einem zweiten Abholversuch, dass das Tier bereits unterwegs ist.

## Umsetzung in der Schreibtisch-App

Der Electron-Hauptprozess in `desktop/main.mjs` verwaltet Gerätekopplung, Freigaben, Transfer und Auftragsstatus. Das bestehende Leistensymbol bietet die manuelle Bedienung. Über `desktop/preload.cjs` erhält die Darstellung Ereignisse für Aufbruch, Ankunft, Aufnahme und Rückkehr. Beide Rechner animieren das Tier auf ihrem eigenen Gelände. Die vorhandenen Sprung- und Tragebewegungen liefern die Grundlage für den Portalsprung und die ZIP-Datei im Maul.

Ist der Zielrechner offline oder die Datei inzwischen verschwunden, bleibt das Tier vor dem Abflug zu Hause und der Auftrag meldet den Grund. Bricht die Verbindung unterwegs ab, kehrt das Tier mit leerem Maul zurück. Eine unvollständige Kopie bleibt als temporäre Datei vom Zielnamen getrennt. Eine eindeutige Auftrags-ID erlaubt nach dem Wiederverbinden den Abgleich beider Apps, auch wenn lediglich die Empfangsbestätigung verloren ging.

## Woran die erste Fassung erkennbar ist

- Für zwei einzeln angeforderte PDFs kehrt Putzi zweimal mit je einer PDF im Maul zurück. Für die als ZIP angeforderte Präsentation genügt eine Reise.
- Derselbe Auftrag lässt sich einmal aus Codex und einmal aus Claude Code auslösen. Beide finden denselben freigegebenen Bestand und zeigen den tatsächlichen Abschluss an.
- Beim Beispielauftrag liegt der Suchbegriff nur im Folientitel. Beide Clients finden die Präsentation im freigegebenen GitHub-Ordner. Bei der Rückkehr ist das ZIP-Symbol zwischen Putzis Zähnen sichtbar. Nach dem Entpacken auf dem Laptop lässt sie sich einschließlich ihrer lokalen Medien öffnen. Eine benachbarte, fachfremde Projektdatei bleibt am Heim-PC.
- Bei einem Test mit Heimnetz und Mobilfunk-Hotspot ist die Reise auf beiden Schreibtischen zu sehen. Die zurückgebrachte PDF stimmt byteweise mit dem Original überein.
- Ist auf dem Laptop während der Reise ein anderes Fenster aktiv, erscheint bei Putzis bestätigter Ankunft das Headset-Porträt darüber. Die Tastatureingabe bleibt im aktiven Fenster. Unter dem Porträt folgen die Meldungen zum Packen, Übertragen und zur bestätigten Ablage.
- Ein schlafender Heim-PC, eine entzogene Freigabe und ein Verbindungsabbruch führen zu einer verständlichen Rückmeldung. Nach dem Wiederverbinden gibt es pro Auftrag höchstens eine fertige Kopie.
