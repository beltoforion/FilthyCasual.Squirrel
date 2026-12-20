#!/bin/bash
# Dieselben Bildpaare in Echtzeit und vierfacher Zeitlupe zeigen.
set -eu
cd "${1:?Bitte den Ausgabeordner von compare-desktop.mjs angeben}"
: > list.txt
printf ';FFMETADATA1\ntitle=Eichhörnchen im Bewegungsvergleich\n' > chapters.txt
position=0
encode_clip() {
  local id=$1 start=$2 end=$3 speed=$4 scene=$5
  local file="$id-$start-$speed.mp4" msg='Echtzeit'
  local count=$(((end-start)*speed)) rate=$((60/speed))
  if [ "$speed" = 4 ]; then msg='Zeitlupe   × 0,25'; fi
  local title="drawtext=font=Lato:text='$msg':fontcolor=0xc4d0d5:fontsize=22:y=37"
  ffmpeg -y -nostdin -loglevel error -filter_complex_threads 2 \
    -threads 2 -framerate "$rate" -start_number "$start" -i "$id/0-%03d.png" \
    -threads 2 -framerate "$rate" -start_number "$start" -i "$id/1-%03d.png" \
    -filter_complex "[0:v]fps=60[l];[1:v]fps=60[r];[l][r]hstack=shortest=1,$title:x=180,$title:x=1060,format=yuv420p" \
    -frames:v "$count" -an -c:v libx264 -threads 4 -preset veryfast -crf 15 -g 60 "$file"
  test "$(ffprobe -v error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 "$file")" = "$count" ||
    { echo "Unvollständige Bildfolge für $scene" >&2; exit 1; }
  echo "file '$file'" >> list.txt
  printf '[CHAPTER]\nTIMEBASE=1/60\nSTART=%d\nEND=%d\ntitle=%s · %s\n' \
    "$position" "$((position+count))" "$scene" "$msg" >> chapters.txt
  position=$((position+count))
}
encode_clip 0 0 192 1 'Bodenlauf und Wende'
encode_clip 0 10 54 4 'Antritt und Bremsen'
encode_clip 0 96 146 4 'Wende und Rückweg'
encode_clip 1 0 144 1 'Sprung auf die Fensterkante'
encode_clip 1 25 86 4 'Absprung und Landung'
encode_clip 2 0 282 1 'Aufstieg und Abstieg'
encode_clip 2 125 205 4 'Wende an der Wand'
encode_clip 3 0 150 1 'Schwanzbewegung im Stand'
encode_clip 3 69 132 4 'Schwanzbewegung im Stand'
encode_clip 4 0 624 1 'Hinsetzen, Nagen und Aufstehen'
encode_clip 4 14 69 4 'Hinsetzen und Greifen'
encode_clip 4 556 599 4 'Aufstehen'
ffmpeg -nostdin -loglevel error -y -f concat -safe 0 -i list.txt -f ffmetadata -i chapters.txt \
  -map 0:v -map_metadata 1 -map_chapters 1 -c copy -movflags +faststart Vergleich.mp4
