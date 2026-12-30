#!/bin/sh
# The same views twice, with other graphics settings, side by side in shots/ab-<view>.jpg: first settings left, second right. Needs ffmpeg.
#   sh tools/ab.sh pc look bench,locker medium '{"shade":0}' '{"shade":2}'
set -e; cd "$(dirname "$0")/.."; d=$1; f=$2; v=$3; q=$4
for n in a b; do [ $n = a ] && e=$5 || e=$6; rm -rf shots/$n; node tools/device.mjs "$d" "$f:$v" "$q" --pictures --close-tabs --effects="$e" | cut -c1-260; mkdir -p shots/$n; mv shots/"$d-$f"-*.png shots/$n/; done
for k in $(echo "$v" | tr , ' '); do ffmpeg -loglevel error -y -i "shots/a/$d-$f-$k.png" -i "shots/b/$d-$f-$k.png" -filter_complex "hstack,scale=1700:-1" "shots/ab-$k.jpg"; done; ls shots/ab-*
