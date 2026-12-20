"""Profile in mm. X entlang des Knochens, Y dorsal, Z quer wie in skeletonFrames.js."""
import numpy as np

rng = np.random.default_rng(20261219)
skin, coat = [], []
limb_scale = {}


def unit(a):
    return a / np.maximum(1e-8, np.linalg.norm(a, axis=-1, keepdims=True))


def blend(a, b, weight):
    return np.array(a) + (np.array(b) - a) * np.asarray(weight)[..., None]


def fade(x):
    t = np.clip(x, 0, 1)
    return t*t*(3-2*t)


EYE_X, EYE_Y = 29.5, 4.2
EYE_RADIUS = 4.91


def eye_edge(u, arc, vertical):
    """Gemeinsame Lidspalte von Hornhaut, Lidkante und behaartem Saum."""
    # Das Unterlid ist flacher als der obere Bogen. Beide laufen zum
    # nasenseitigen Augenwinkel hin schmal aus.
    opening = arc*(1-.096*u)*(1-.32*fade((u-.22)/.78))
    y = EYE_Y - .56*u - .54*fade((u-.5)/.5) + vertical*opening*(3.78+.38*vertical)
    z = 15.75 - 1.56*u + arc*(.82-.44*vertical)
    return y,z


def surface(region, bone, rows, color, hairs=0, length=0, lay=1, sides=24, material=0, side=1):
    """Station = (Längsposition, Höhe, vertikaler Radius, halbe Breite, Seitenversatz)."""
    x, y, h, w, z = np.array([(*r, 0)[:5] for r in rows], float).T[:, :, None]
    # Das Muskelprofil auf die Achse des zugehörigen Knochens legen.
    if region in limb_scale:
        x = x * limb_scale[region]
    ids = np.broadcast_to(bone, (len(rows),))
    phi = np.arange(sides) * (2*np.pi / sides)
    c, s = np.cos(phi), np.sin(phi)
    up = y + h*c
    across = z + w*s
    if region == 'head':
        # Gewölbter Jochbogen, flache Augenhöhle, paarige Schnurrhaarkissen.
        across *= 1 - .085*c
        across += s*(1.53*np.exp(-((x-24)/11.5)**2-((up+5)/7.6)**2)
                     - 1.02*np.exp(-((x-EYE_X)/5.2)**2-((up-5)/3.8)**2)
                     + 1.72*np.exp(-((x-47)/6.7)**2-((up+7.5)/5.56)**2))
        # Orbitalbogen und eingeschnürter Nasenansatz zwischen den Augen.
        orbit = np.hypot((x-EYE_X)/1.07,up-EYE_Y+.1*(x-EYE_X))
        across += s*(1.21*np.exp(-((orbit-5.96)/2.56)**2)
                     - 1.28*np.exp(-((x-38)/4.3)**2-((up-4)/5.9)**2))
        # Flache Rinne zwischen den beiden Tasthaarpolstern.
        up += fade((x-42)/7)*fade(-c)*np.exp(-(across/1.6)**2)*1.49
        # Der Nasenrücken geht in die behaarte Oberkante des Nasenspiegels über.
        x = x + fade((x-51)/4)*fade(c+.27)*.33
    if region == 'Nase':
        # Breitere Nasenflügel über der schmalen Oberlippe. Zwei gebogene
        # Einziehungen und eine flache Mittelrinne am vorderen Nasenspiegel.
        across *= .79+.29*c
        slit = np.exp(-((np.abs(across)-2.94)/1.01)**2-((up+6.6-.39*(np.abs(across)-3))/.64)**2)
        x = x - .52*fade(c+.38) - .85*slit*fade((x-53.7)/1.3) - .24*np.exp(-(across/.44)**2)*fade(-c+.44)
        up -= .48*fade(-c)*np.exp(-(across/1.53)**2)
    if region == 'Cornea':
        # Die Hornhaut wölbt sich bis zur Lidkante. Die innere Hälfte
        # verschwindet hinter der Augenhöhle, auch von schräg vorne.
        u = (x-EYE_X)/EYE_RADIUS
        arc = np.sqrt(np.maximum(0,1-u*u))
        up, edge = eye_edge(u,arc,c)
        across = np.sign(z)*edge + 2.34*s*arc
    if region == 'ear':
        # Die Muschel öffnet sich seitlich und nach vorn, mit eingerolltem Rand.
        rim = 3.5*fade((np.abs(c)-.47)/.53)*fade((24-x)/9)
        fold = 1.14*np.exp(-((x-9+up*.46)/1.55)**2)
        across = side*(s*w + rim + fold - .91 - .41*up - .109*x)
        if side < 0:
            up, across = up[:, ::-1], across[:, ::-1]
    points = np.stack(np.broadcast_arrays(x, up, across), axis=-1)
    along = np.gradient(points, axis=0)
    if ids[0] != ids[-1]:
        along[:, :, 0] = 13
    around = np.roll(points, -1, axis=1) - np.roll(points, 1, axis=1)
    normals = unit(np.cross(around, along))
    tint = np.broadcast_to(color, points.shape).copy()
    if region == 'trunk':
        tint = blend(tint, [.76, .68, .53], fade((-c-.29)*7))
    elif region == 'head':
        tint = blend(tint, [.38,.153,.055], fade((x-20)/22)*fade((6-up)/9))
        tint = blend(tint, [.71, .53, .33], fade((-up-9)*.22))
        # Auch die Haut zwischen den feinen Lidhaaren ist hell pigmentiert.
        tint = blend(tint, [.59,.416,.289], fade((7.3-orbit)/1.98))
        tint = blend(tint, [.046,.022,.018], fade((5.19-orbit)/1.01))
    elif region == 'Nase':
        tint = blend(tint,[.034,.009,.005],fade(slit*1.72))
        tint *= (.71+.31*fade(c+.46))[...,None]
        # Die Oberkante des Nasenspiegels geht ins kürzere Gesichtsfell über.
        tint = blend(tint,[.088,.032,.019],fade(c*1.65-.45)*.84)
    elif region == 'Cornea':
        # Iris im lokalen Augenraum. Der obere Lidrand beschattet sie.
        distance = np.hypot(u, (up-EYE_Y+.52*u)/4.63)
        iris = fade((distance-.54)/.14)*fade((.94-distance)/.13)
        tint += (iris*(.34+.66*fade((6-up)/5)))[...,None]*[.058,.023,.007]
    elif region == 'ear':
        tint = blend(tint, [.33, .098, .049], fade(normals[:, :, 2]*side))
    idx = np.arange(len(rows)*sides).reshape(-1, sides)
    a, b = idx[:-1], np.roll(idx, -1, axis=1)[:-1]
    faces = np.stack((a,b,b+sides,a,b+sides,a+sides),axis=-1).reshape(-1,3)
    caps = []
    for j in range(1, sides-1):
        caps.extend([(0,j+1,j), (idx[-1,0],idx[-1,j],idx[-1,j+1])])
    skin.append((points.reshape(-1,3),normals.reshape(-1,3),tint.reshape(-1,3),
                 np.repeat(ids,sides),material,np.vstack((faces,caps)),region))
    if not hairs:
        return

    # Flächengewichtete Stichprobe. Zwei Bindungen je Haarwurzel für die
    # Zwischenräume zwischen benachbarten Wirbeln.
    area = np.linalg.norm(np.cross(around, along), axis=-1)
    weights = (area[:-1]+area[1:]).ravel()
    i,j = np.divmod(rng.choice(len(weights), hairs, p=weights/weights.sum()), sides)
    k = (j+1) % sides
    f = rng.random(hairs)
    t = rng.random(hairs)
    root_a = blend(points[i,j],points[i,k],f)
    root_b = blend(points[i+1,j],points[i+1,k],f)
    root = blend(root_a,root_b,t)
    n = unit(blend(blend(normals[i,j],normals[i,k],f),blend(normals[i+1,j],normals[i+1,k],f),t))
    x,y,z = root.T
    u = (i+t)/(len(rows)-1)
    top = blend(c[j,None],c[k,None],f).ravel()
    base = np.broadcast_to(color,root.shape).copy()
    axis = np.zeros_like(n)
    axis[:,0] = lay
    lift = np.full(hairs,.44)
    size = rng.normal(1,.119,hairs).clip(.64,1.43)*length
    # Sekundärhaar und längere, etwas gröbere Grannen.
    guard = rng.random(hairs) < .145
    size *= np.where(guard,1.19,.97)
    radius = np.where(guard,.043,.033)
    lag = .14
    if region == 'trunk':
        axis[:,1] = -.45*(1-top*top)
        base = blend([.374,.116,.039],[.134,.057,.032],fade(top+.04))
        border = -.26 + .034*np.sin(u*19) + .08*fade((u-.59)*4) + rng.normal(0,.026,hairs)
        base = blend(base,[.97,.91,.78],fade((border-top)*11+.6))
        size *= .98 + .16*top
    elif region == 'head':
        eye = np.hypot((x-EYE_X)/1.07, y-EYE_Y+.1*(x-EYE_X))
        size *= .59 + .41*fade((43-x)/18)
        size *= .23+.77*fade((eye-4.15)/3.67)
        size[eye<4.19] = 0
        axis[:,1] = -.18 + .73*np.tanh((y-4)/1.5)*np.exp(-((x-29)/7)**2)
        # Haare an den Lidwinkeln laufen am Auge vorbei.
        around_eye = fade((9-eye)/3.8)
        axis[:,0] += around_eye*1.74*fade((x-EYE_X)/4)
        axis[:,1] += around_eye*np.tanh((y-EYE_Y)/1.7)*.67
        # Kühler Scheitel und fein melierte Wangen unterhalb des Jochbogens.
        crown = fade((y-5)/12)*fade((39-x)/19)
        cheek = np.exp(-((x-23)/13)**2-((y+5)/7)**2)
        base = blend(base,[.155,.054,.021],crown*.78)
        base = blend(base,[.43,.179,.067],fade((x-20)/22)*.69)
        base = blend(base,[.63,.32,.134],cheek*.72)
        axis[:,1] -= .18*cheek
        base = blend(base,[.98,.93,.8],fade((-y-8.6)*.22))
        # Der helle Saum ist am Oberlid wärmer, an der Wange weicher.
        dorsal = fade((y-EYE_Y+.1*(x-EYE_X)+1)/2)
        lid = blend([.72,.55,.42],[.94,.69,.46],dorsal)
        base = blend(base,lid,fade((7.22-eye)/1.86)*fade((eye-4.1)/.92))
        base[eye<4.14] = [.037,.009,.005]
        lift *= .84
        muzzle = fade((x-39)/10)*fade((4-y)/8)
        base = blend(base,[.62,.304,.104],muzzle)
        bridge = fade((x-30)/15)*fade((y+8)/9)
        base = blend(base,[.179,.069,.026],bridge*.66)
        base = blend(base,[.93,.75,.49],muzzle*fade((-y-8.3)/4))
        size *= 1-.22*bridge
        # Vereinzelte dunklere Stellen am Ansatz der Tasthaare.
        pores = np.cos(1.4*y+.27*x)**8 * np.cos(1.1*x-.41*y)**6
        base *= (1-.49*muzzle*pores)[:,None]
        size *= 1-.16*muzzle
        size *= 1-.76*fade((x-51.5)/3.5)*fade((-y-4.76)/2.3)
        base = blend(base,[.18,.076,.031],fade((x-47)/4)*fade((y+8)/4))
        base = blend(base,[.203,.082,.026],fade((x-46)/4)*fade((y+9)/3)*fade((1-y)/4)*.51)
        axis[:,2] = .48*np.sign(z)*muzzle
        # Der Haarsaum bedeckt den Übergang zur Oberkante der Nase.
        nose = fade((x-51)/3.4)*fade((y+6.6)/2)
        axis[:,0] += .74*nose
        axis[:,1] -= .53*nose
        size *= 1-.17*nose
        base = blend(base,[.84,.65,.41],fade((-y-7.6)/4.3)*muzzle)
    elif region == 'jaw':
        size *= fade((-y-7.5)/4.3)
        base = blend([.41,.18,.076],base,fade((-y-10)/4.5))
    elif region == 'ear':
        inside = n[:,2]*side > .28
        hollow = inside & (np.abs(top) < .75)
        size[hollow] *= .55
        base = blend(base,[.085,.024,.014],hollow)
        base = blend(base,[.56,.29,.135],hollow*fade(1.38-np.abs(x-9+y*.46))*.37)
        brush = (x > 14) & ((~inside) | (x > 19))
        size[brush] += (x[brush]-14)*rng.uniform(.83,2.62,brush.sum())
        axis[brush,1] = -.11 + .019*y[brush] + .047*np.sin(x[brush]*1.42+y[brush])
        axis[brush,2] = side*(-.202 + .006*z[brush]*side + .065*np.cos(y[brush]*1.8))
        lift[brush] = .098
        base[brush] *= rng.uniform(.19,.42,(brush.sum(),1))
        base[inside & ~brush] *= .81
        lag = .33
    elif region == 'tail':
        # Breite Fahne mit zweifarbigen Deckhaaren, seitlich etwas flacher.
        lift = (.61 + .105*np.sin(3*u))*(1-.73*fade((u-.69)/.31))
        lift *= 1-.45*fade((.13-u)/.13)
        lock = np.sin(u*54 + top*5) * np.cos(z*.54+top*3)
        size *= (.42 + .58*fade(u/.32))*(1-.12*fade((u-.8)/.2))*(1+.09*lock)
        size = np.minimum(size, 70)
        lift *= 1+.155*lock
        radius *= 1.31
        n[:,2] *= .69
        base = blend([.112,.028,.011],[.39,.102,.026],rng.random(hairs))
        base *= (1-.48*fade((u-.65)/.35))[:,None]
        # Dunkle Unterwolle und längere zimtfarbene Grannen.
        base *= np.where(guard[:,None],1.02,.68)
        axis[:,1] = .17*np.sin(u*29+top*3) + .097*lock
        axis[:,2] = .08*np.cos(u*23) + .074*np.sin(z*.7+u*34)
        lag = .47
    elif region == 'thigh':
        base = blend(base,[.163,.066,.037],.81)
        axis[:,1] = -.45
        size *= 1-.5*u
    elif region == 'Wade':
        base = blend(base,[.191,.069,.032],.88)
        # Über der Achillessehne geht das lange Wadenfell in den kurzen Fersenbesatz über.
        size *= 1-.91*fade((x-30)/21)
    elif region in ['hand','foot','digit']:
        size[top<-.4] = 0
        radius *= .76
    # Einzelne längere Deckhaare stehen aus der dichten Unterwolle hervor.
    # An Lidern und Nasenspiegel bleibt der Besatz eng anliegend.
    if region in ('trunk','head','thigh'):
        accent = guard.astype(float)
        if region == 'head':
            accent *= fade((eye-5.8)/3)*fade((54-x)/9)
        size *= 1+.123*accent
        lift += .118*accent
    # Gerichtete Strähnen mit räumlich korrelierten Abweichungen.
    flow = axis - n*(axis*n).sum(axis=1,keepdims=True)
    flow += .085*np.sin(root[:,[2,0,1]]*.84+root*.31)
    if region == 'Lidfalte':
        # Am inneren Augenwinkel läuft das Fell vom Lidspalt weg.
        flow[:,0] = np.tanh((x-EYE_X-1)/2)
        flow[:,1] = .94*np.tanh((y-EYE_Y+.1*(x-EYE_X))/.65)
        flow[:,2] = .07*np.sign(z)
        size *= .49*fade((EYE_X+EYE_RADIUS-x)/2.5)
        lift *= .41
    if region == 'ear':
        flow[brush] = axis[brush]
    direction = unit(.86*unit(flow)+n*lift[:,None]+rng.normal(0,.108 if region=='tail' else .061,root.shape))
    if region == 'ear':
        direction[brush] = unit(.78*direction[brush]+.22*unit(axis[brush]))
        radius[brush] *= .87
        size[brush & guard] *= 1.12
    if region == 'head':
        # Im kurzen Fell des Nasenrückens liegen die Helligkeiten enger
        # beieinander. Die dunklen Haaransätze der Vibrissen bleiben sichtbar.
        spread = .234 - .045*fade((x-30)/13)
        base *= rng.lognormal(-.5*spread**2,spread)[:,None]
    else:
        base *= rng.lognormal(-.015,.17,(hairs,1))
    base *= np.where(guard[:,None],1.13,1)
    tip = base * np.array([1.13,1.28,1.47])
    if region in ('trunk','head','thigh'):
        # Helle und dunkle Grannen in Wuchsrichtung, wenige goldene Spitzen.
        gold = fade((np.sin(x*3.71-y*2.7+z*4.6)-.42)*2)
        tip *= (1 + accent*(.97*gold-.16))[:,None]
    # Helle gebänderte Grannen zwischen den kürzeren Wollhaaren.
    if region in ('trunk','head','thigh','Wade','tail','Oberarm','Unterarm'):
        band = fade((np.cos(y*7.57+z*2.9+x*3.1)+.4)*1.3)
        strength = .33 if region in ('thigh','trunk','tail','Wade') else .19
        tip = blend(tip,[.79,.65,.52],(guard*.82+.18)*band*strength)
    if region == 'ear':
        tip[brush] *= [.53,.61,.68]
    if region in ['head','ear','tail','trunk','thigh']:
        # Dunkle Grannen zwischen den hellen Spitzen. Die Helligkeit variiert
        # auch zwischen benachbarten Haarbüscheln, in beiden Farbvarianten.
        tuft = np.sin(.77*y+.4*x)*np.sin(.71*z-.28*x)
        base *= (1+.055*tuft)[:,None]
        tip *= (1+.078*tuft)[:,None]
        tip[guard & (tuft<-.24)] *= [.63,.68,.74]
    if region in ['tail','trunk','thigh']:
        tip = blend(tip,[.74,.56,.4],guard*(rng.random(hairs)<.18)*.23)
    add_hair(ids[i], ids[i+1], t, root_a, root_b, direction, unit(n), base, tip, size, radius, lag, region)


def add_hair(a,b,t,ra,rb,d,n,base,tip,size,radius,lag,region):
    params = np.column_stack((size,radius,np.full_like(size,lag),rng.random(len(t))))
    data = np.column_stack((a,b,t,ra,rb,d,n,base,tip,params))
    coat.append((region,data[size > .12]))


def oval(name, bone, xyz, r, color, material=0, sides=20):
    rows = [(xyz[0]-r[0]*np.cos(v),xyz[1],r[1]*np.sin(v),r[2]*np.sin(v),xyz[2])
            for v in np.linspace(.015,np.pi-.015,17)]
    surface(name,bone,rows,color,sides=sides,material=material)


def build(motion):
    L = {k:v*1000 for k,v in motion['lengths'].items()}
    limb_scale.update(thigh=L['femur']/47, Wade=L['tibia']/53.5, foot=L['metatarsus']/33,
                      Scapula=L['scapula']/27, Oberarm=L['humerus']/36.5,
                      Unterarm=L['forearm']/36, hand=L['palm']/12)
    rust = [.36,.088,.021]
    chestnut = [.235,.055,.017]
    dark = [.035,.008,.004]
    surface('trunk',[0,0,0,0,*range(1,10),10,10,11],
            [(-9,-7,4,5),(-4,-10,12,14),(6,-13,19,19),(21,-15,23,22),
             (0,-17,25,23),(0,-18,26,23),(0,-18,26,22),(0,-17,25,21),
             (0,-18,26,22),(0,-18.5,26.5,23),(0,-18,26,23),(0,-16,24,22),
             (0,-13,22,20),(3,-8,19.5,17),(14,-4,17,15),(6,-3,15,14)],
            rust,106000,10.8,-1,48)
    # Kopfkontur in mm, nach BOUM-2022.2.12. Flacher Scheitel über
    # dem Hirnschädel, breite Jochbögen, dann gerader Nasenrücken.
    # Der bewegliche Unterkiefer ergänzt die untere Kontur.
    profile = [(-8,7,-10,9),(-5,12,-15,12),(0,15,-16.2,14),(5,16.9,-17.1,15.2),
               (11,18.05,-17.7,16.55),(16,18.76,-18.15,17.42),(20,18.88,-18.51,17.85),
               (24,18.36,-18.56,17.81),(27,17.51,-18.12,17.42),(29.5,16.51,-17.14,16.74),
               (32,15.4,-16.9,15.96),(34,14.23,-16.45,15.14),(36,13.01,-16.04,14.11),
               (38,11.67,-15.56,12.76),(40,10.48,-14.55,11.22),(42,9.23,-13.53,10.22),
               (44,8.0,-13.24,9.41),(46,6.83,-13.11,8.79),(48,5.51,-12.96,8.55),
               (50,4.16,-12.43,7.84),(52,2.4,-11.58,6.63),(53.6,.61,-10.36,5.03),
               (54.54,-1.4,-8.36,3.8),(54.97,-3.68,-6.76,2.25)]
    surface('head',11,[(x,(hi+lo)/2,(hi-lo)/2,w) for x,hi,lo,w in profile],
            rust,71000,4.62,-1,64)
    # Querachse durch die Kondylen. Die Winkel und der vordere
    # Mandibulakörper folgen der tieferen Kontur unter den Backenzähnen.
    surface('jaw',12,[(-2,-6.5,4.5,8),(0,-7.3,8.8,12.5),(4,-8.9,9.2,13.7),
                      (9,-10,8.5,12.8),(14,-11.9,7.9,10.9),(18,-13.3,7,9.3),
                      (22,-13.75,6.22,7.41),(26,-13.5,5.22,6.18),
                      (29,-13.1,4.18,5.4),(31,-12.64,3.48,4.69),(33,-12.74,2.83,4.13),
                      (34.55,-12.43,2.05,3.4),(35.61,-12.22,1.14,2.62),
                      (36.21,-12.14,.42,1.46)],
            [.76,.61,.41],8400,2.75,-1)
    surface('Nase',11,[(52,-6,1.9,4.2),(53.15,-6.32,2.3,5.27),(54.1,-6.56,2.42,5.26),
                       (54.68,-6.6,2.28,4.97),(55.24,-6.7,2.05,4.52),(55.61,-6.77,1.56,3.8),
                       (55.82,-6.84,1.1,2.82),(55.97,-6.94,.39,1.44)],
            [.249,.105,.082],sides=48,material=2)
    for side in (-1,1):
        surface('Oberlippe',11,[(49,-12.24,.23,.27,side*4.54),
                (50.72,-11.68,.29,.43,side*4),(52.2,-10.94,.36,.33,side*3.1),
                (53.44,-10.1,.35,.32,side*1.72),(54.1,-9.41,.23,.14,side*.08)],
                [.086,.024,.016],sides=12)
        surface('Mundwinkel',11,[(40,-13.17,.12,.18,side*6.86),
                (42,-13.04,.21,.33,side*6.36),(44,-12.94,.27,.39,side*5.78),
                (47,-12.66,.25,.41,side*5.21),(49,-12.12,.33,.41,side*4.52),
                (50.7,-11.5,.21,.38,side*3.9)],dark,sides=10)
        surface('Naris',11,[(53.99,-5.75,.18,.16,side*4.34),(54.65,-6.07,.42,.31,side*4.01),
                (55.01,-6.63,.37,.31,side*3.49),(55.43,-6.95,.26,.25,side*2.88),
                (55.6,-7.15,.09,.16,side*2.51)],[.017,.005,.003],sides=12)
        oval('Incisivus',11,(46.5,-12,side*.93),(1.05,2.25,.84),[.59,.31,.095],3,10)
        oval('Incisivus',12,(31.28,-12.17,side*.88),(.85,2.1,.78),[.56,.31,.12],3,10)
        oval('Cornea',11,(EYE_X,EYE_Y,side*15),(EYE_RADIUS,4.63,4.26),[.004,.003,.0027],1,40)
        # Behaarter heller Orbitalrand, darunter der schmale dunkle Lidrand.
        for upper in (True,False):
            fold, rim = [], []
            for a in np.linspace(.035,np.pi-.035,25):
                arc = np.sin(a)
                x = EYE_X + EYE_RADIUS*np.cos(a)
                y,z = eye_edge(np.cos(a),arc,1 if upper else -1)
                rim.append((x,y,.19+.15*arc,.395,side*z))
                fold.append((x,y+(1.53 if upper else -1.26)*arc,
                             .18+.59*arc,1.04,side*(z+(-.32 if upper else .92)*arc)))
            surface('Lid',11,rim[::-1],dark,sides=10)
            surface('Lidfalte',11,fold[::-1],[.689,.462,.305] if upper else [.65,.472,.345],
                    1550,1.77,-1,sides=12)
        surface('ear',13 if side==1 else 14,
                [(-4,0,3.5,1.4),(1,.4,5,1.9),(5,.6,6.7,1.8),(7,.6,6.85,1.64),
                 (9,.6,7.1,1.48),(11,.6,7.05,1.38),(13,.5,6.88,1.3),
                 (15,.4,6.55,1.2),(19,0,5.4,1),(22,-.8,4,.78),(24,-1.4,2.7,.66),
                 (25,-1.7,.42,.3)],chestnut,9800,3.52,sides=32,side=side)
        hairs = 21
        ra = rng.normal((46.25,-7.4,10.27*side),(1.6,1.36,.41),(hairs,3))
        d = unit(np.column_stack((rng.uniform(-1.35,.72,hairs),rng.uniform(-.65,.29,hairs),
                                  np.full(hairs,side))))
        ra[:3] = [31,9.6,12.45*side]
        d[:3] = unit(np.array([[.4,.8,side],[.3,.65,side],[-.2,.7,side]]))
        col = np.tile(dark,(hairs,1))
        col[::5] = [.42,.36,.25]
        ids = np.full(hairs,11)
        whisker_length = rng.uniform(21,46,hairs)
        whisker_length[:3] *= .58
        add_hair(ids,ids,ids*0,ra,ra,d,np.tile([0,1,0],(hairs,1)),col,col,
                 whisker_length,np.full(hairs,.048),.11,'Vibrissen')
    for hind in (True,False):
        for side in range(2):
            b = (15 if hind else 23) + side*4
            if hind:
                surface('thigh',b,[(-16,-3,3,4),(-11,-3,14,9),(0,-2,20,13),
                        (12,-2.5,21,14),(24,-1,18,12.8),(36,0,13,10),(46,0,9,8),
                        (51,0,6,6),(54,0,2,2)],chestnut,16700,11.4)
                surface('Wade',b+1,[(-6,0,5,5),(0,0,9,8),(10,-1,10,8.4),
                        (20,-1.4,8.9,7),(33,-.5,5.5,5),(48,0,3.6,4),(56,0,3,3)],rust,8800,8.5)
                surface('foot',b+2,[(-4,0,2,3),(0,0,4.3,4.4),(10,0,4.3,5.2),
                        (23,-.4,3.9,7.5),(33,-.8,3.5,8.6),(36,-.9,2.3,7.5)],rust,2700,3.7)
            else:
                surface('Scapula',b,[(-2,0,3,3),(6,0,9,6.1),(20,0,11,8.2),(30,0,7,6)],rust,3300,5)
                surface('Oberarm',b+1,[(-7,0,4,4),(0,0,11,9),(13,0,12,9.4),
                        (25,0,9,7.4),(37,0,7,6),(41,0,4,4)],rust,6700,9.2)
                surface('Unterarm',b+2,[(-5,0,4,3),(1,0,7,6.1),(10,0,6.7,6.2),
                        (25,0,4.5,4.3),(34,0,3.6,3.9),(38,0,2,3.1)],rust,5900,6.1)
                surface('hand',b+3,[(-3,0,2,3),(2,0,3.6,5),(8,-.4,3.7,6.8),(14,-.6,2.5,7)],
                        rust,1200,3.4)
            count = 5 if hind else 4
            for j,fraction in enumerate([.63,.94,1,.95,.72] if hind else [.8,1,.97,.79]):
                offset = (j-(count-1)/2)*(1 if side else -1)
                start = -1 if hind else L['palm']-1
                length = (L['toes'] if hind else L['fingers'])*fraction
                def finger(t,y,h,w):
                    return (start+length*t,y,h,w,offset*(3.28+1.83*t))
                surface('digit',b+3,[finger(0,-.8,2.32,2.14),finger(.32,-.7,2.1,1.89),
                        finger(.6,.12,1.96,1.69),finger(.8,-.37,1.6,1.54),finger(.86,-.56,1,1)],
                        [.269,.074,.025],400,2.1,sides=12)
                surface('Kralle',b+3,[finger(.78,0,1.14,1),finger(.88,-.08,.88,.8),
                        finger(.97,-.78,.53,.42),finger(1.035,-1.93,.085,.085)],
                        [.072,.032,.016],sides=10,material=2)
    q = np.linspace(0,1,15)
    surface('tail',np.arange(31,46),[(0,0,r,r*.87) for r in 6.7+3.1*np.sin(q*np.pi)-q**2*4],
            chestnut,69000,49,sides=32)
    # Die behaarte Unterlippe sitzt vor den Schneidezähnen und folgt
    # beim Nagen der Mandibula. Der Greifpunkt der Zähne bleibt erhalten.
    surface('jaw',12,[(29,-13.55,2.71,5.1),(31,-13.41,2.44,4.75),
                      (32.7,-13.39,2.04,4.25),(34.16,-12.89,1.85,3.03),
                      (35.34,-12.49,1.3,1.8)], [.52,.298,.137],2600,1.99,-1)
    rings = motion['nut']
    surface('Nuss',46,[(r['x']*1000,0,r['ry']*1000,r['rz']*1000) for r in rings],
            [.36,.105,.022],material=4)
