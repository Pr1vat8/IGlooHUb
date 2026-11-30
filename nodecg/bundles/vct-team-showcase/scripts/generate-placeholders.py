"""Generate original sample logos/portraits for local preview (not real player photos)."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pathlib import Path
from math import sin
ROOT=Path(__file__).resolve().parents[1]
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font=lambda sz:ImageFont.truetype(FONT,sz)
TEAMS=[('alpha','#ff4655',(255,70,85),'ALP'),('bravo','#24c9d8',(38,203,218),'BRV')]
for folder,accent,clr,short in TEAMS:
    p=ROOT/'data'/'teams'/folder
    # shield mark
    im=Image.new('RGBA',(430,430),(0,0,0,0));d=ImageDraw.Draw(im)
    d.polygon([(215,26),(382,86),(359,298),(215,404),(71,298),(48,86)],fill=(17,27,41,255),outline=clr,width=16)
    d.polygon([(215,67),(345,113),(323,278),(215,356),(107,278),(85,113)],outline=(240,248,255,180),width=4)
    d.line([(115,180),(215,111),(315,180)],fill=clr,width=14)
    bb=d.textbbox((0,0),short,font=font(77));tw=bb[2]-bb[0];d.text(((430-tw)/2,197),short,font=font(77),fill='white')
    im.save(p/'logo.png', optimize=True)
    for i in range(5):
        w,h=540,820;im=Image.new('RGB',(w,h));pix=im.load()
        for y in range(h):
            for x in range(w):
                blend=(x/w*.36+y/h*.64)
                noise=int(7*sin(x/45+i*1.6)*sin(y/65))
                pix[x,y]=(max(0,min(255,int(9+clr[0]*blend*.13)+noise)),max(0,min(255,int(22+clr[1]*blend*.17)+noise)),max(0,min(255,int(40+clr[2]*blend*.15)+noise)))
        d=ImageDraw.Draw(im,'RGBA')
        for k in range(-6,15):
            x=k*61+50+i*17
            d.polygon([(x,-30),(x+12,-30),(x-130,h+40),(x-145,h+40)],fill=(*clr,24))
        d.ellipse([170,138,374,354],fill=(6,13,23,255),outline=(*clr,210),width=6)
        d.ellipse([188,164,355,330],fill=(35+i*4,46+i*4,65+i*3,255))
        d.polygon([(174,335),(367,335),(492,475),(540,820),(0,820),(35,475)],fill=(7,15,26,255))
        d.polygon([(240,343),(301,343),(330,480),(270,570),(212,480)],fill=(27,37,55,255))
        d.line([(45,477),(185,384),(230,585)],fill=(*clr,180),width=12)
        d.line([(495,477),(359,384),(315,585)],fill=(*clr,180),width=12)
        d.rectangle([0,727,w,820],fill=(4,11,20,230))
        d.text((25,744),'DEMO PORTRAIT  •  REPLACE ME',font=font(20),fill=(220,232,244,255))
        im.save(p/'players'/f'player-{i}.png',optimize=True)
# client-supplied style PNG example
im=Image.new('RGB',(1920,1080),(8,14,24));d=ImageDraw.Draw(im,'RGBA')
for k in range(-2,20):
    x=k*175
    d.polygon([(x,0),(x+70,0),(x-230,1080),(x-300,1080)],fill=(255,70,85,20 if k%2 else 10))
d.rectangle((0,0,1920,18),fill=(245,72,88,255))
d.rectangle((0,1061,1920,1080),fill=(245,72,88,255))
for k in range(25):
    y=100+k*35
    d.line([(0,y),(1920,y)],fill=(255,255,255,6),width=1)
im.save(ROOT/'data'/'clients'/'demo'/'showcase-background.png',optimize=True)
print('Created sample logos, ten placeholder portraits, and a sample client background.')
