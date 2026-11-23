"""Generate dependency-free PNG app icons from a tiny pixel alphabet."""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'icons'
FONT = {
    '1': ['010','110','010','010','111'], '2': ['111','001','111','100','111'],
    '3': ['111','001','111','001','111'], '4': ['101','101','111','001','001'],
    '5': ['111','100','111','001','111'], '6': ['111','100','111','101','111'],
    '7': ['111','001','010','010','010'], '8': ['111','101','111','101','111'],
    '9': ['111','101','111','001','111'],
}

def png(size):
    bg = (246,244,237); paper = (255,253,249); line = (61,118,88); thin = (124,169,138); ink = (50,107,75)
    pixels = bytearray(bytes(bg) * size * size)
    def rect(x0,y0,x1,y1,color):
        for y in range(max(0,y0),min(size,y1)):
            for x in range(max(0,x0),min(size,x1)):
                off = (y*size+x)*3; pixels[off:off+3] = bytes(color)
    def scale(n): return round(n*size/512)
    rect(scale(77),scale(77),scale(435),scale(435),line)
    rect(scale(91),scale(91),scale(421),scale(421),paper)
    for n in (199,313):
        rect(scale(n-5),scale(91),scale(n+6),scale(421),thin)
        rect(scale(91),scale(n-5),scale(421),scale(n+6),thin)
    dot = max(2, scale(13))
    for idx in range(9):
        cx = scale(143 + (idx%3)*113); cy = scale(143 + (idx//3)*113)
        glyph = FONT[str(idx+1)]; width = 3*dot; height = 5*dot
        for gy,row in enumerate(glyph):
            for gx,on in enumerate(row):
                if on == '1': rect(cx-width//2+gx*dot,cy-height//2+gy*dot,cx-width//2+(gx+1)*dot,cy-height//2+(gy+1)*dot,ink)
    raw = b''.join(b'\0' + pixels[y*size*3:(y+1)*size*3] for y in range(size))
    def chunk(tag,data): return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')

for size in (180,192,512):
    (ROOT / f'icon-{size}.png').write_bytes(png(size))
