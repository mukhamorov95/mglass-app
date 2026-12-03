from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "output" / "pdf" / "M-Glass_premium_price_list.pdf"

FONT_DIR = Path("/System/Library/Fonts/Supplemental")
PROJECT_FONT_DIR = ROOT / "public" / "fonts"
pdfmetrics.registerFont(TTFont("Arial", str(PROJECT_FONT_DIR / "PTSans-Regular.ttf")))
pdfmetrics.registerFont(TTFont("ArialBold", str(PROJECT_FONT_DIR / "PTSans-Bold.ttf")))
pdfmetrics.registerFont(TTFont("Georgia", str(FONT_DIR / "Georgia.ttf")))
pdfmetrics.registerFont(TTFont("GeorgiaBold", str(FONT_DIR / "Georgia Bold.ttf")))

W, H = A4

INK = HexColor("#171A18")
PAPER = HexColor("#F7F4EE")
PAPER_2 = HexColor("#EFEAE0")
WHITE = HexColor("#FFFFFF")
MUTED = HexColor("#747873")
LINE = HexColor("#D8D2C7")
FOREST = HexColor("#135C43")
FOREST_DARK = HexColor("#0F4635")
FOREST_PALE = HexColor("#E2EEE7")
BRASS = HexColor("#B99A62")
RED = HexColor("#DA3B30")


def set_font(c, name, size):
    c.setFont(name, size)


def text(c, x, y, value, font="Arial", size=10, color=INK):
    c.setFillColor(color)
    set_font(c, font, size)
    c.drawString(x, y, value)


def text_right(c, x, y, value, font="Arial", size=10, color=INK):
    c.setFillColor(color)
    set_font(c, font, size)
    c.drawRightString(x, y, value)


def text_center(c, x, y, value, font="Arial", size=10, color=INK):
    c.setFillColor(color)
    set_font(c, font, size)
    c.drawCentredString(x, y, value)


def tracking_text(c, x, y, value, font="ArialBold", size=8, color=MUTED, tracking=1.5):
    c.setFillColor(color)
    c.setFont(font, size)
    obj = c.beginText(x, y)
    obj.setCharSpace(tracking)
    obj.textOut(value)
    c.drawText(obj)


def multiline(c, x, y, lines, font="Arial", size=10, leading=13, color=INK):
    for i, line in enumerate(lines):
        text(c, x, y - i * leading, line, font, size, color)


def draw_logo(c, x, y):
    # Faceted M mark: deliberately geometric to echo cut glass.
    c.saveState()
    c.translate(x, y)
    c.setFillColor(RED)
    p = c.beginPath()
    p.moveTo(0, 34)
    p.lineTo(13, 31)
    p.lineTo(25, 16)
    p.lineTo(37, 31)
    p.lineTo(50, 34)
    p.lineTo(50, 4)
    p.lineTo(37, -3)
    p.lineTo(37, 19)
    p.lineTo(25, 3)
    p.lineTo(13, 19)
    p.lineTo(13, -3)
    p.lineTo(0, 4)
    p.close()
    c.drawPath(p, fill=1, stroke=0)
    text_center(c, 25, -20, "GLASS", "Arial", 15, WHITE)
    tracking_text(c, 0, -33, "ИЗДЕЛИЯ ИЗ СТЕКЛА", "ArialBold", 4.5, BRASS, 0.35)
    c.restoreState()


def old_price(c, cx, y, value):
    size = 7.4
    text_center(c, cx, y, value, "Arial", size, MUTED)
    width = stringWidth(value, "Arial", size)
    c.setStrokeColor(MUTED)
    c.setLineWidth(0.65)
    c.line(cx - width / 2, y + 2.7, cx + width / 2, y + 2.7)


def draw_price_cell(c, cx, row_top, new, old=None):
    if new == "-":
        text_center(c, cx, row_top - 30, "-", "Arial", 12, HexColor("#B8B6B0"))
        return
    text_center(c, cx, row_top - 24, new, "ArialBold", 11.2, FOREST)
    if old:
        old_price(c, cx, row_top - 40, old)


def draw_bullet(c, x, y, value, green=True, size=9.3):
    c.setFillColor(FOREST if green else LINE)
    c.circle(x, y + 3, 2.8, fill=1, stroke=0)
    text(c, x + 11, y, value, "Arial", size, INK)


def build():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(OUT), pagesize=A4, pageCompression=1)
    c.setTitle("M-Glass - премиальный прайс-лист на стекло")
    c.setAuthor("M-Glass")

    c.setFillColor(PAPER)
    c.rect(0, 0, W, H, fill=1, stroke=0)

    # Premium hero panel.
    c.setFillColor(INK)
    c.roundRect(24, 670, W - 48, 148, 16, fill=1, stroke=0)
    c.setFillColor(HexColor("#202522"))
    c.roundRect(38, 684, 104, 120, 12, fill=1, stroke=0)
    draw_logo(c, 65, 735)

    c.setStrokeColor(BRASS)
    c.setLineWidth(0.8)
    c.line(157, 695, 157, 793)

    tracking_text(c, 178, 785, "ПРАЙС-ЛИСТ · 2026", "ArialBold", 7.4, BRASS, 1.25)
    multiline(c, 178, 751, ["Стекло в готовом", "изделии"], "GeorgiaBold", 22, 25, WHITE)
    multiline(
        c,
        178,
        694,
        ["Для расчёта душевых, дверей, перегородок,", "ограждений и других изделий из закалённого стекла"],
        "Arial",
        7.9,
        11,
        HexColor("#C8CBC8"),
    )

    # Discount card.
    c.setFillColor(FOREST_PALE)
    c.roundRect(417, 692, 154, 103, 12, fill=1, stroke=0)
    text(c, 433, 757, "-10%", "ArialBold", 27, FOREST_DARK)
    multiline(c, 433, 735, ["Партнёрская скидка для", "постоянных покупателей"], "ArialBold", 8.5, 12, FOREST_DARK)
    multiline(c, 433, 707, ["Все цены в таблице указаны уже", "с учётом скидки 10%."], "Arial", 7.4, 10, FOREST_DARK)

    # Price basis line.
    text(c, 36, 652, "Цена за 1 м² стекла в готовом изделии, с НДС.", "ArialBold", 9.2, INK)
    text(c, 36, 638, "Закалка и обработка кромки включены.", "Arial", 8.4, MUTED)
    text_right(c, W - 36, 638, "от 11.09.2026", "Arial", 8.4, MUTED)

    # Table geometry.
    x0, x1 = 36, W - 36
    name_w = 174
    col_w = (x1 - x0 - name_w) / 5
    col_centers = [x0 + name_w + col_w * (i + 0.5) for i in range(5)]
    table_top = 620
    header_h = 49

    c.setFillColor(INK)
    c.roundRect(x0, table_top - header_h, x1 - x0, header_h, 10, fill=1, stroke=0)
    tracking_text(c, x0 + 15, table_top - 33, "НАИМЕНОВАНИЕ СТЕКЛА", "ArialBold", 7.1, HexColor("#D4D3CE"), 0.85)
    text_center(c, x0 + name_w + (x1 - x0 - name_w) / 2, table_top - 15, "ТОЛЩИНА СТЕКЛА", "ArialBold", 7.2, BRASS)
    for cx, label in zip(col_centers, ["4 мм", "5 мм", "6 мм", "8 мм", "10 мм"]):
        text_center(c, cx, table_top - 34, label, "ArialBold", 10, WHITE)

    rows = [
        (["Прозрачное", "марка М1"], ["1 620 ₽", "1 890 ₽", "1 980 ₽", "2 790 ₽", "3 240 ₽"], ["1 800 ₽", "2 100 ₽", "2 200 ₽", "3 100 ₽", "3 600 ₽"]),
        (["Осветлённое CrystalVision"], ["2 970 ₽", "-", "3 870 ₽", "5 580 ₽", "6 750 ₽"], ["3 300 ₽", None, "4 300 ₽", "6 200 ₽", "7 500 ₽"]),
        (["Сатинированное", "бесцветное"], ["2 070 ₽", "2 610 ₽", "2 970 ₽", "3 960 ₽", "5 220 ₽"], ["2 300 ₽", "2 900 ₽", "3 300 ₽", "4 400 ₽", "5 800 ₽"]),
        (["CrystalVision Matelux", "сатинированное осветлённое"], ["2 790 ₽", "-", "4 320 ₽", "5 940 ₽", "7 380 ₽"], ["3 100 ₽", None, "4 800 ₽", "6 600 ₽", "8 200 ₽"]),
        (["Сатин тонированный", "бронза, графит"], ["2 970 ₽", "3 150 ₽", "4 050 ₽", "5 760 ₽", "6 750 ₽"], ["3 300 ₽", "3 500 ₽", "4 500 ₽", "6 400 ₽", "7 500 ₽"]),
        (["Тонированное", "бронза, графит"], ["2 250 ₽", "2 520 ₽", "3 150 ₽", "4 320 ₽", "4 950 ₽"], ["2 500 ₽", "2 800 ₽", "3 500 ₽", "4 800 ₽", "5 500 ₽"]),
    ]
    row_h = 49.5
    y = table_top - header_h
    for i, (labels, new_prices, old_prices) in enumerate(rows):
        bottom = y - row_h
        c.setFillColor(WHITE if i % 2 == 0 else HexColor("#F1EEE7"))
        c.rect(x0, bottom, x1 - x0, row_h, fill=1, stroke=0)
        c.setFillColor(BRASS)
        c.rect(x0, bottom, 2.2, row_h, fill=1, stroke=0)
        if len(labels) == 1:
            text(c, x0 + 14, y - 29, labels[0], "ArialBold", 9.6, INK)
        else:
            text(c, x0 + 14, y - 21, labels[0], "ArialBold", 9.7, INK)
            text(c, x0 + 14, y - 37, labels[1], "Arial", 7.8, MUTED)
        for cx, new, old in zip(col_centers, new_prices, old_prices):
            draw_price_cell(c, cx, y, new, old)
        c.setStrokeColor(LINE)
        c.setLineWidth(0.45)
        c.line(x0, bottom, x1, bottom)
        y = bottom

    # Table legend.
    legend_y = y - 22
    text(c, x0, legend_y, "1 620 ₽", "ArialBold", 8.2, FOREST)
    text(c, x0 + 39, legend_y, "- цена партнёра со скидкой 10%", "Arial", 7.5, MUTED)
    old_price(c, x0 + 224, legend_y, "1 800 ₽")
    text(c, x0 + 257, legend_y, "- цена без скидки", "Arial", 7.5, MUTED)
    text(c, x0 + 373, legend_y, "-", "Arial", 8.5, MUTED)
    text(c, x0 + 383, legend_y, "в этой толщине не предлагаем", "Arial", 7.5, MUTED)

    # Information cards.
    card_y, card_h = 104, 110
    gap = 14
    card_w = (x1 - x0 - gap) / 2
    for card_x in (x0, x0 + card_w + gap):
        c.setFillColor(WHITE)
        c.setStrokeColor(LINE)
        c.setLineWidth(0.65)
        c.roundRect(card_x, card_y, card_w, card_h, 10, fill=1, stroke=1)

    tracking_text(c, x0 + 15, card_y + 86, "КАК ПОСЧИТАТЬ ИЗДЕЛИЕ", "ArialBold", 7.7, BRASS, 1.0)
    formula_x = x0 + 15
    formula_y = card_y + 62
    formula_size = 9.1
    formula_a = "Площадь стекла, м² ×"
    formula_b = "цена из таблицы"
    text(c, formula_x, formula_y, formula_a, "ArialBold", formula_size, INK)
    formula_y -= 15
    text(c, formula_x, formula_y, formula_b + " +", "ArialBold", formula_size, FOREST)
    formula_y -= 14
    text(c, formula_x, formula_y, "дополнительные операции", "ArialBold", formula_size, INK)
    c.setFillColor(LINE)
    c.circle(x0 + 18, card_y + 21, 2.8, fill=1, stroke=0)
    text(c, x0 + 29, card_y + 18, "Для деталей небольшой площади действует", "Arial", 7.8, INK)
    text(c, x0 + 29, card_y + 8, "минимальная стоимость", "Arial", 7.8, INK)

    x_card2 = x0 + card_w + gap
    tracking_text(c, x_card2 + 15, card_y + 86, "СЧИТАЕТСЯ ОТДЕЛЬНО", "ArialBold", 7.7, BRASS, 1.0)
    draw_bullet(c, x_card2 + 18, card_y + 58, "Сверление отверстий и вырезы")
    draw_bullet(c, x_card2 + 18, card_y + 37, "Фацет")
    draw_bullet(c, x_card2 + 18, card_y + 16, "Триплекс")

    # Footer.
    c.setStrokeColor(BRASS)
    c.setLineWidth(0.7)
    c.line(x0, 91, x1, 91)
    tracking_text(c, x0, 73, "ТЕЛЕФОН", "ArialBold", 6.3, MUTED, 0.6)
    text(c, x0, 57, "+7 (925) 933 50 33", "ArialBold", 9.4, INK)
    tracking_text(c, 168, 73, "САЙТ", "ArialBold", 6.3, MUTED, 0.6)
    text(c, 168, 57, "mglass.pro", "ArialBold", 9.4, INK)
    tracking_text(c, 257, 73, "ПОЧТА", "ArialBold", 6.3, MUTED, 0.6)
    text(c, 257, 57, "mglass.ceo@gmail.com", "ArialBold", 9.4, INK)
    text_right(c, x1, 71, "M-Glass - производство и монтаж изделий", "Arial", 7.3, MUTED)
    text_right(c, x1, 59, "из стекла и зеркал", "Arial", 7.3, MUTED)

    c.showPage()
    c.save()

    reader = PdfReader(str(OUT))
    assert len(reader.pages) == 1
    print(OUT)


if __name__ == "__main__":
    build()
