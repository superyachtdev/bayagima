"""Packs a finished film so that the home page can play it while it loads.

    python3 scripts/pack-film.py in.mp4 public/film/name-wide.mp4

The pictures are copied as they are, so nothing is lost. The film is cut into half-second parts,
and its length is written at the front, which Safari needs to loop it. Needs ffmpeg.
"""

import struct
import subprocess
import sys

source, target = sys.argv[1:]


def probe(entries):
    command = ["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", entries]
    return subprocess.check_output([*command, "-of", "csv=p=0", source], text=True).split()[0]


codec = probe("stream=codec_name")
seconds = float(probe("format=duration"))
subprocess.run(
    ["ffmpeg", "-v", "error", "-y", "-i", source, "-map", "0:v:0", "-c", "copy"]
    + (["-tag:v", "hvc1"] if codec == "hevc" else [])
    + ["-frag_duration", "500000", "-movflags"]
    + ["+empty_moov+default_base_moof+negative_cts_offsets", target],
    check=True,
)

data = bytearray(open(target, "rb").read())


def grow(box, by):
    at = data.index(box) - 4
    size = struct.unpack(">I", data[at : at + 4])[0]
    data[at : at + 4] = struct.pack(">I", size + by)
    return at


scale = struct.unpack(">I", data[data.index(b"mvhd") + 16 : data.index(b"mvhd") + 20])[0]
length = struct.pack(">I4sII", 16, b"mehd", 0, round(seconds * scale))
grow(b"moov", len(length))
at = grow(b"mvex", len(length)) + 8
data[at:at] = length
open(target, "wb").write(data)
