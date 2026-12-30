"""Prende i blocchi grafici dal modulo M10a originale di Man Evotech, senza modificarli, e li scrive in man-blocchi.js.
Uso: python3 prove/estrai-modello-man.py "Modello Preventivo Man Evotech.docx"
Se Man Evotech aggiorna il modulo: rilanciare con il nuovo file, rifare assets/modelli/man.docx e controllare le prove."""
import json, re, sys, zipfile
from lxml import etree
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
corpo = etree.fromstring(zipfile.ZipFile(sys.argv[1]).read('word/document.xml')).find(W + 'body')
def pulito(e):
    s = etree.tostring(e, encoding='unicode', with_tail=False)
    i = s.index('>'); s = re.sub(r' xmlns:\w+="[^"]*"', '', s[:i]) + s[i:]  # i prefissi comuni sono già dichiarati in cima a man.docx
    s = re.sub(r' w\d*:(rsid\w*|paraId|textId)="[^"]*"', '', s)
    return re.sub(r'<w:proofErr[^>]*/>|<w:lastRenderedPageBreak/>', '', s)
def testo(e): return ''.join(t.text or '' for t in e.iter(W + 't'))
P = {  # nome: (posizione nel modulo, inizio del testo atteso)
 'destinatario': (0, 'Spett.le'), 'numero': (6, 'Nr. Documento'), 'pagine': (7, 'Nr. Pagine'), 'data': (8, 'Data'), 'v11': (9, ''), 'oggetto': (10, 'Oggetto'), 'v12': (11, ''),
 'saluto': (15, 'Spett.le'), 'lettera': (17, 'come da'), 'vLettera': (18, ''), 'firma1': (25, 'MAN'), 'firma2': (26, 'Dirett'), 'firma3': (27, 'Andrea'), 'firmaImg': (28, ''), 'vFirma': (29, ''),
 'salto': (35, ''), 'vCorpo': (37, ''), 'premessa': (38, 'PREMESSA'), 'vPremessa': (39, ''), 'premessa1': (40, 'Costit'), 'premessa2': (41, 'I dati'), 'vProposta': (42, ''),
 'proposta': (43, 'PROPOSTA'), 'testo': (45, '[Descr'), 'titolo': (49, '[TITOLO'), 'vTitolo': (50, ''), 'punto': (51, '[Att'), 'importi': (54, 'Importo'), 'vImporti': (55, ''),
 'riassuntivo': (86, 'RIASSUNTIVO'), 'tariffe': (87, '[Att'), 'vTariffe': (88, ''), 'vOpzioni': (91, ''), 'opzioni': (92, 'OPZIONI'), 'vOpz': (93, ''), 'opzioniTesto': (94, 'Le opz'), 'opzioniTab': (96, 'Att'),
 'saltoCond': (98, ''), 'condizioni': (99, 'CONDIZIONI'), 'vCond': (100, ''), 'cond': (101, 'Tariffe'), 'cond2': (105, 'Eventuali'), 'vAcc': (109, ''), 'accettazione': (112, 'ACCETT'), 'vAcc1': (113, ''),
 'acc1': (114, 'Per acc'), 'acc2': (115, '(comp'), 'vAcc2': (116, ''), 'azienda': (117, 'Azienda'), 'nome': (119, 'Nome'), 'luogo': (121, 'Luogo'), 'timbro': (123, 'Timbro'), 'linea': (126, '____'),
}
out = {}
for k, (i, t) in P.items():
    assert testo(corpo[i]).startswith(t) and (t or not testo(corpo[i])), (k, i, testo(corpo[i]))
    out[k] = pulito(corpo[i])
open('src/lib/preventivi/man-blocchi.js', 'w').write('// Generato da prove/estrai-modello-man.py: blocchi originali del modulo M10a di Man Evotech. NON modificare a mano.\nexport default ' + json.dumps(out, ensure_ascii=False, indent=1) + '\n')
