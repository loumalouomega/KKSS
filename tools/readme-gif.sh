#!/usr/bin/env bash
# Compose the README walkthrough from the fluid tutorial. Requires ImageMagick 7 and DejaVu Sans.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/images/workflow.gif"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd doc/public/screenshots

# Keep the captions outside the captures. The right pane is 640 × 456.
slide() {
  local step=$1 title=$2 description=$3
  shift 3
  magick -size 960x500 xc:'#14191f' \
    -fill '#36424f' -draw 'rectangle 24,465 265,469' \
    -fill '#53d9ce' -draw "rectangle 24,465 $((24+step*40)),469" \
    -font DejaVu-Sans-Bold -pointsize 16 -annotate +24+46 "KKSS    /    0$step   of   06" \
    -fill white -pointsize 30 -annotate +24+171 "$title" \
    -font DejaVu-Sans -fill '#d2dde9' -pointsize 19 -annotate +24+295 "$description" \
    \( "$@" -background '#161a21' -gravity center -extent 640x456 \) \
    -gravity northwest -geometry +298+22 -composite "$tmp/$step.png"
}
slide 1 'Sketch the\nchannel' 'Cut a circular obstacle\nfrom a 2 m channel.' \
  tutorial-fluid-geometry.png -resize 640x456
slide 2 'Name the\nboundaries' 'Assign the inlet, outlet,\nwalls and obstacle to\nseparate Parts.' tutorial-fluid-parts.png -resize 640x456
slide 3 'Generate\nthe mesh' 'Refine the mesh near\nthe obstacle in Gmsh.\nExport as MDPA.' tutorial-fluid-fe-mesh.png -resize 640x456
slide 4 'Set the flow\nconditions' 'Use a 0.1 m/s inlet,\nzero outlet pressure\nand no slip on the\nobstacle.' \
  tutorial-fluid-setup.png tutorial-fluid-setup-conditions.png -resize 320x -background '#161a21' -gravity north +append -crop 640x456+0+0 +repage
slide 5 'Run the\nKratos case' 'Generate the case files.\nSolve for 5 seconds in\nsteps of 0.1 seconds.' \
  \( tutorial-fluid-setup-solver.png -crop 536x810+0+0 +repage \) \
  \( tutorial-fluid-setup-solver.png -crop 536x810+0+1914 +repage \) +append -resize 640x -gravity north -crop 640x456+0+0 +repage
slide 6 'Inspect the\nwake' 'Watch the velocity field\nevolve. Blue marks slow\nflow downstream of\nthe obstacle.' xc:'#161a21'

magick "$tmp/6.png" null: \( tutorial-fluid-velocity.gif -coalesce \) \
  -geometry +298+52 -compose Over -layers composite +repage "$tmp/frame-%03d.png"
magick "$tmp/"[1-5].png "$tmp"/frame-*.png \
  -set delay '%[fx:t==n-1?220:t<5?240:16]' +dither -colors 256 -layers Optimize -loop 0 "$out"
