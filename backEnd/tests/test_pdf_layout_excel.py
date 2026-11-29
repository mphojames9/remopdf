"""Run with:  python -m unittest tests.test_pdf_layout_excel   (from the backEnd folder)

Needs pdfplumber, openpyxl and Pillow (all in requirements.txt). The PDFs are built by hand
below, so no PDF-writing library is required.
"""
import io
import unittest

from openpyxl import load_workbook

from routers import pdf_layout_excel as m


def make_pdf(content, width=612, height=792, rotate=0):
    """A one-page PDF whose page is exactly `content` (raw PDF drawing operators)."""
    stream = content.encode("latin-1")
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Rotate {rotate} /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
        f"<< /Length {len(stream)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return out


def text(x, y, string, font="F1", size=10, rgb="0 g"):
    return f"BT /{font} {size} Tf {rgb} {x} {y} Td ({string}) Tj ET\n"


def dashboard_pdf():
    c = ""
    # two stacked KPI cards in one colored block, cut by a white divider bar
    c += "0.28 0.43 0.11 rg 40 560 100 170 re f\n"
    c += "1 1 1 rg 40 644 100 1.5 re f\n"
    c += text(60, 700, "220.00", "F2", 14, "1 1 1 rg") + text(60, 686, "START WEIGHT", "F1", 8, "1 1 1 rg")
    c += text(60, 610, "180.00", "F2", 14, "1 1 1 rg") + text(60, 596, "END WEIGHT", "F1", 8, "1 1 1 rg")
    c += text(160, 735, "GOALS", "F2", 18, "0.25 g")
    # a chart: frame + bars + gridlines + a label that must stay inside the picture
    c += "0.1 0.4 0.4 RG 0.5 w 160 540 380 150 re S\n"
    for i in range(10):
        c += f"0.09 0.39 0.44 rg {170 + i * 34} 545 18 {20 + i * 11} re f\n"
    for i in range(4):
        c += f"0.85 G 0.5 w 165 {570 + i * 30} m 535 {570 + i * 30} l S\n"
    c += text(300, 675, "SALES CHART", "F1", 7)
    return make_pdf(c)


def table_pdf():
    c = "0.12 0.31 0.47 rg 40 680 300 20 re f\n"
    c += text(45, 686, "Item", "F2", 10, "1 1 1 rg") + text(145, 686, "Units", "F2", 10, "1 1 1 rg") + text(245, 686, "Total", "F2", 10, "1 1 1 rg")
    rows = [("Widget", "126", "6,822.90"), ("Gadget", "194", "16,024.40"), ("Sprocket", "325", "17,260.75")]
    for i, (name, units, total) in enumerate(rows):
        y = 666 - i * 20
        c += text(45, y, name) + text(235 - 5.56 * len(units) - 4, y, units) + text(335 - 4.3 * len(total) - 8, y, total)
    c += "0.5 G 0.5 w\n"
    for y in (700, 680, 660, 640, 620):
        c += f"40 {y} m 340 {y} l S\n"
    for x in (40, 140, 240, 340):
        c += f"{x} 700 m {x} 620 l S\n"
    return make_pdf(c)


def cells(ws):
    return {c.coordinate: c.value for row in ws.iter_rows() for c in row if c.value is not None}


class Dashboard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pdf = dashboard_pdf()
        cls.xlsx, cls.stats = m.pdf_to_layout_xlsx(cls.pdf)
        cls.ws = load_workbook(io.BytesIO(cls.xlsx)).active

    def test_chart_is_detected_and_routed_to_the_layout_engine(self):
        self.assertEqual(m.analyze_pdf(self.pdf)["figures"], 1)

    def test_chart_becomes_one_picture_and_its_label_stays_inside_it(self):
        self.assertEqual(len(self.ws._images), 1)
        everything = " ".join(str(v) for v in cells(self.ws).values())
        self.assertNotIn("SALES CHART", everything)

    def test_picture_is_anchored_to_a_block_of_cells(self):
        a = self.ws._images[0].anchor
        self.assertGreater(a.to.col, a._from.col)
        self.assertGreater(a.to.row, a._from.row)

    def test_each_kpi_card_is_its_own_merged_filled_cell(self):
        merged = [str(r) for r in self.ws.merged_cells.ranges]
        text_by_cell = {k: str(v) for k, v in cells(self.ws).items()}
        owners = [k for k, v in text_by_cell.items() if "220.00" in v or "180.00" in v]
        self.assertEqual(len(owners), 2, text_by_cell)
        self.assertNotEqual(owners[0], owners[1])
        for coord in owners:
            # a card spanning several rows is one merged cell; the text lives in its top-left cell
            for rng in self.ws.merged_cells.ranges:
                if coord in rng:
                    self.assertEqual(coord, f"{rng.start_cell.column_letter}{rng.start_cell.row}", (coord, merged))
            fill = self.ws[coord].fill
            self.assertEqual(fill.fill_type, "solid")
            self.assertNotIn(fill.fgColor.rgb[-6:], ("FFFFFF", "000000"))
        # the number and its label share one cell, each keeping its own look
        self.assertIn("START WEIGHT", text_by_cell[owners[0]] + text_by_cell[owners[1]])

    def test_title_is_a_normal_cell_with_its_font(self):
        coord = next(k for k, v in cells(self.ws).items() if v == "GOALS")
        self.assertEqual(self.ws[coord].font.size, 18)
        self.assertTrue(self.ws[coord].font.b)

    def test_gridlines_are_hidden_like_the_pdf_page(self):
        self.assertFalse(self.ws.sheet_view.showGridLines)


class Table(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pdf = table_pdf()
        cls.xlsx, _ = m.pdf_to_layout_xlsx(cls.pdf)
        cls.ws = load_workbook(io.BytesIO(cls.xlsx)).active

    def test_a_plain_table_is_left_to_the_table_engine(self):
        self.assertEqual(m.analyze_pdf(self.pdf)["figures"], 0)

    def test_header_band_gives_each_heading_its_own_cell(self):
        values = cells(self.ws)
        by_value = {v: k for k, v in values.items() if isinstance(v, str)}
        for heading in ("Item", "Units", "Total"):
            self.assertIn(heading, by_value)
        rows = {by_value[h][1:] for h in ("Item", "Units", "Total")}
        cols = {by_value[h][0] for h in ("Item", "Units", "Total")}
        self.assertEqual(len(rows), 1, "headings should share a row")
        self.assertEqual(len(cols), 3, "headings should be in three different columns")

    def test_numbers_are_real_numbers_in_the_same_columns_as_their_headings(self):
        values = cells(self.ws)
        by_value = {v: k for k, v in values.items()}
        self.assertEqual(values[by_value[126]], 126)
        self.assertAlmostEqual(values[by_value[6822.9]], 6822.9)
        self.assertEqual(by_value[126][0], by_value["Units"][0])
        self.assertEqual(by_value[6822.9][0], by_value["Total"][0])
        self.assertLessEqual(self.ws.max_column, 4)
        self.assertEqual(self.ws[by_value[6822.9]].number_format, "#,##0.00")


class Helpers(unittest.TestCase):
    def test_fonts(self):
        self.assertEqual(m._font_parts("ABCDEF+Arial-BoldMT"), ("Arial", True, False))
        self.assertEqual(m._font_parts("ArialMT"), ("Arial", False, False))
        self.assertEqual(m._font_parts("Arial-Black"), ("Arial Black", False, False))
        self.assertEqual(m._font_parts("TimesNewRomanPS-ItalicMT"), ("Times New Roman", False, True))
        self.assertEqual(m._font_parts(None), ("Arial", False, False))

    def test_numbers(self):
        self.assertEqual(m._as_number("220.00"), (220.0, "0.00"))
        self.assertEqual(m._as_number("1,234.50"), (1234.5, "#,##0.00"))
        self.assertEqual(m._as_number("-7"), (-7.0, "0"))
        self.assertEqual(m._as_number("12%"), (0.12, "0%"))
        self.assertIsNone(m._as_number("007"))        # codes keep their leading zeros
        self.assertIsNone(m._as_number("3/29/2027"))  # dates stay text
        self.assertIsNone(m._as_number("START DATE"))


class Failure(unittest.TestCase):
    def test_a_blank_page_is_reported_not_turned_into_an_empty_sheet(self):
        with self.assertRaises(m.LayoutConversionError):
            m.pdf_to_layout_xlsx(make_pdf(""))

    def test_rotated_pages_are_declined_so_the_route_can_fall_back(self):
        pdf = make_pdf(text(60, 700, "Hello") + "0.2 0.5 0.3 rg 60 500 150 60 re f\n", rotate=90)
        self.assertEqual(m.analyze_pdf(pdf)["figures"], 0)
        with self.assertRaises(m.LayoutConversionError):
            m.pdf_to_layout_xlsx(pdf)

    def test_each_page_becomes_a_sheet_named_after_it(self):
        pdf = dashboard_pdf()
        xlsx, stats = m.pdf_to_layout_xlsx(pdf)
        self.assertEqual(stats["pages"], 1)
        self.assertEqual(load_workbook(io.BytesIO(xlsx)).sheetnames, ["Page 1"])

    def test_garbage_is_an_error(self):
        with self.assertRaises(Exception):
            m.pdf_to_layout_xlsx(b"not a pdf")


if __name__ == "__main__":
    unittest.main()
