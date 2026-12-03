"""Export PDF d'une page pour présenter aux élus (reportlab)."""
from __future__ import annotations

import io
from datetime import date
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

LOGO = Path(__file__).parent / "assets" / "embleme.png"


def euros(x: float) -> str:
    if x >= 1_000_000:
        return f"{x / 1_000_000:.1f} M€".replace(".", ",")
    if x >= 1_000:
        return f"{x / 1_000:.0f} k€"
    return f"{x:.0f} €"


def generer(territoire: str, synthese: dict, top: list[dict], budget: dict | None, poids: dict,
            communes: dict, simule: bool) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm,
                            topMargin=12 * mm, bottomMargin=10 * mm, title=f"CrueProtect – {territoire}")
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=17, spaceAfter=2, alignment=0)
    h2 = ParagraphStyle("h2", parent=ss["Heading3"], fontSize=11, spaceBefore=6, spaceAfter=3,
                        textColor=colors.HexColor("#0d3f86"))
    p = ParagraphStyle("p", parent=ss["BodyText"], fontSize=8.5, leading=11)
    small = ParagraphStyle("s", parent=p, fontSize=7, leading=9, textColor=colors.HexColor("#555555"))
    titre = [Paragraph(f"CrueProtect – Prévention des inondations : {territoire}", h1),
             Paragraph(f"Note de synthèse pour les élus – {date.today().strftime('%d/%m/%Y')}"
                       + (" – <b>DONNÉES SIMULÉES</b>" if simule else ""), small)]
    entete = Table([[Image(str(LOGO), 16 * mm, 16 * mm), titre]], colWidths=[20 * mm, None])
    entete.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (0, 0), 0)]))
    el = [entete, Spacer(1, 4)]

    kpi = [["Immeubles collectifs\nanalysés", "Immeubles\nà risque élevé", "Habitants\nexposés",
            "Dommages estimés\n(crue type 1910)", "Coût annuel\nmoyen attendu"],
           [str(synthese["nb_batiments"]), str(synthese["nb_a_risque"]), f"{synthese['habitants_exposes']:,}".replace(",", " "),
            euros(synthese["dommages_reference"]), euros(synthese["dommages_annuels"])]]
    t = Table(kpi, colWidths=[36 * mm] * 5)
    t.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, 0), 7.5), ("FONTSIZE", (0, 1), (-1, 1), 14),
        ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"), ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#eef5f8")),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#9fc3d3")), ("TOPPADDING", (0, 1), (-1, 1), 6),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 6)]))
    el += [t]

    el.append(Paragraph("Immeubles prioritaires", h2))
    rows = [["#", "Adresse", "Commune", "Logts", "Priorité", "Exposition", "Social", "Dommages crue"]]
    for i, b in enumerate(top, 1):
        rows.append([i, Paragraph(b["adresse"], small), communes.get(b["commune"], b["commune"]), b["nb_log"],
                     f"{b['priorite']:.0f}", b["scores"]["exposition"], b["scores"]["social"],
                     euros(b["dommages"]["reference"])])
    t = Table(rows, colWidths=[7 * mm, 62 * mm, 30 * mm, 12 * mm, 15 * mm, 18 * mm, 13 * mm, 24 * mm], repeatRows=1)
    t.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 7.5), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0d3f86")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("ROWBACKGROUNDS", (0, 1), (-1, -1),
                                                       [colors.white, colors.HexColor("#f4f7f9")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    el.append(t)

    if budget and budget["nb_interventions"]:
        el.append(Paragraph(f"Programme de prévention proposé pour un budget de {euros(budget['budget'])}", h2))
        el.append(Paragraph(
            f"<b>{budget['nb_interventions']} interventions</b> sur <b>{len(budget['batiments'])} immeubles</b> "
            f"pour <b>{euros(budget['cout_total'])}</b>. Dommages évités sur 10 ans : "
            f"<b>{euros(budget['evite_10ans'])}</b> ; en cas de crue type 1910 : <b>{euros(budget['evite_reference'])}</b>. "
            "Chaque euro investi évite en moyenne <b>" + f"{budget['ratio']:.1f}".replace(".", ",")
            + " €</b> de dommages sur 10 ans.", p))
        par_type: dict = {}
        for it in budget["interventions"]:
            d = par_type.setdefault(it["libelle"], [0, 0, 0])
            d[0] += 1
            d[1] += it["cout"]
            d[2] += it["evite_10ans"]
        rows = [["Intervention", "Nombre", "Coût", "Dommages évités (10 ans)"]] + [
            [k, v[0], euros(v[1]), euros(v[2])] for k, v in sorted(par_type.items(), key=lambda kv: -kv[1][2])]
        t = Table(rows, colWidths=[90 * mm, 20 * mm, 30 * mm, 40 * mm])
        t.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 7.5),
                               ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dde9ef")),
                               ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
        el += [Spacer(1, 3), t]
        el.append(Paragraph("<b>La prévention coûte moins cher que la réparation</b> : ces travaux peuvent être "
                            "cofinancés par les assureurs, dont ils réduisent les sinistres futurs.", p))

    el.append(Paragraph("Méthode", h2))
    el.append(Paragraph(
        f"Score de priorité = moyenne pondérée de l'exposition ({poids['exposition']:.0%}), de la vulnérabilité "
        f"sociale ({poids['social']:.0%}) et des dommages estimés ({poids['dommages']:.0%}). Exposition : zones "
        "inondables du TRI Seine, remontées de nappe, distance à la Seine, altitude, arrêtés CatNat. Vulnérabilité "
        "sociale : carreaux INSEE Filosofi 200 m (pauvreté, âge, niveau de vie), quartiers prioritaires. Dommages : "
        "règles simples par poste (logements en rez-de-chaussée, équipements, sous-sols, parties communes) selon la "
        "hauteur d'eau de chaque scénario. Sources : BDNB, Géorisques, BRGM, INSEE, IGN, Vigicrues. "
        "Sous-sols et logements en rez-de-chaussée sont estimés par règle.".replace("%", " %"), small))
    doc.build(el)
    return buf.getvalue()
