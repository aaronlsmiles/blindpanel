#!/bin/sh
# Rebuilds the example's synthetic clips, panels and posters, then its take files. Needs ffmpeg and node.
# Every frame carries its own index as ten black or white cells along the top (cell k, 16 px wide, is bit k,
# least significant on the left), so a test can read back which frame a seek landed on.
set -e
cd "$(dirname "$0")"
F="-hide_banner -loglevel error -y"
O="-map_metadata -1 -fflags +bitexact -flags +bitexact"
ENC="-c:v libx264 -pix_fmt yuv420p -crf 18 -an -movflags +faststart -x264-params threads=1"

# clip <name> <fps> <frames>
clip() {
  LAST=$(($3 - 1)); [ "$LAST" -lt 1 ] && LAST=1
  GEQ="if(lt(Y,16), 255*mod(floor(N/pow(2,floor(X/16))),2), clip(70+100*N/$LAST+12*sin(N/4)-70*lt(abs(X-(8+144*N/$LAST)),8),0,255))"
  ffmpeg $F -f lavfi -i "color=c=gray:s=160x90:r=$2,format=yuv420p,geq=lum='$GEQ':cb=128:cr=128" -frames:v "$3" $ENC $O "clip-$1.mp4"
  ffmpeg $F -i "clip-$1.mp4" -frames:v 1 $O "poster-$1.png"
}
clip a 24 121
clip b 24 96
clip c 12 30
clip long 24 720
clip one 24 1

GROUND="color=c=0xf2f0ea:s=160x90:r=1"
ffmpeg $F -f lavfi -i "$GROUND,drawbox=x=30:y=24:w=40:h=40:color=0x1c1915:t=3" -frames:v 1 $O panel-start.png
ffmpeg $F -f lavfi -i "$GROUND,drawbox=x=90:y=24:w=40:h=40:color=0x1c1915:t=3,drawgrid=w=20:h=20:t=1:color=0x1c1915@0.4" -frames:v 1 $O panel-end.png

node make-takes.mjs
