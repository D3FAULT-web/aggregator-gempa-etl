import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock

from src.extract_worker import (
    _month_ranges,
    parse_bmkg_arsip_json,
    parse_bmkg_json,
    parse_gdacs_geojson,
    parse_gdacs_xml,
    parse_usgs_csv,
)
from src.load_worker import _lock_window
from src.replay import load_raw_messages
from src.transform_worker import (
    haversine_km,
    match_score,
    parse_dirasakan,
    parse_gdacs_text,
    parse_usgs_place,
    parse_wilayah,
    transform_record,
)


class TestPipelineCore(unittest.TestCase):
    def setUp(self):
        self.ref_now = datetime(2026, 12, 13, 0, 0, tzinfo=timezone.utc)

    def test_five_multiformat_parsers(self):
        bmkg_live = parse_bmkg_json(
            '{"Infogempa":{"gempa":[{"DateTime":"2025-05-01T03:20:30+00:00",'
            '"Coordinates":"-8.12,112.45","Magnitude":"5.4","Kedalaman":"10 km",'
            '"Wilayah":"Pusat gempa berada di laut 84 km BaratDaya Kab. Malang",'
            '"Dirasakan":"III-IV Malang, Blitar II"}]}}'
        )
        self.assertEqual(len(bmkg_live), 1)

        bmkg_arsip = parse_bmkg_arsip_json(
            '[{"earthquakeAt":"2024-12-02T12:40:03.000Z","latitude":-8.11,"longitude":107.1,'
            '"magnitude":4.5,"depthInKm":21,"locationInIndonesian":"Pusat gempa berada di laut 129 km BaratDaya Kab. Bandung",'
            '"feltOnStations":"III Bungbulang, II Cikajang","bmkgEarthquakeId":"20241202194003"}]'
        )
        self.assertEqual(len(bmkg_arsip), 1)

        usgs = parse_usgs_csv(
            'time,latitude,longitude,depth,mag,id,place,type\n'
            '2025-05-01T03:20:35.000Z,-8.15,112.40,12.0,5.3,us7000test,"80 km SSW of Malang, Indonesia",earthquake'
        )
        self.assertEqual(len(usgs), 1)
        self.assertEqual(usgs[0]["type"], "earthquake")

        xml_str = """<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:georss="http://www.georss.org/georss" xmlns:gdacs="http://www.gdacs.org">
          <channel><item>
            <title>Orange earthquake alert (Magnitude 6.2M, Depth:10km) in Indonesia</title>
            <description>250 thousand people affected</description>
            <pubDate>Thu, 01 May 2025 03:20:40 GMT</pubDate>
            <georss:point>-8.10 112.42</georss:point>
            <gdacs:eventtype>EQ</gdacs:eventtype>
            <gdacs:eventid>1400001</gdacs:eventid>
            <gdacs:alertlevel>Orange</gdacs:alertlevel>
            <gdacs:country>Indonesia</gdacs:country>
          </item></channel>
        </rss>"""
        gdacs_xml = parse_gdacs_xml(xml_str)
        self.assertEqual(len(gdacs_xml), 1)
        self.assertEqual(gdacs_xml[0]["eventid"], "1400001")

        gdacs_geo = parse_gdacs_geojson(
            '{"type":"FeatureCollection","features":[{"type":"Feature",'
            '"geometry":{"type":"Point","coordinates":[106.8,-6.2]},'
            '"properties":{"eventtype":"FL","eventid":555,"alertlevel":"Orange",'
            '"fromdate":"2025-05-01T00:00:00Z","country":"Indonesia"}}]}'
        )
        self.assertEqual(len(gdacs_geo), 1)
        self.assertEqual(gdacs_geo[0]["lat"], -6.2)

    def test_four_nlp_rules(self):
        w = parse_wilayah("Pusat gempa berada di laut 84 km BaratDaya Kab. Malang")
        self.assertTrue(w["parsed"])
        self.assertEqual(w["direction"], "Barat Daya")
        self.assertIn("Kabupaten Malang", w["formatted"])

        d = parse_dirasakan("III-IV Malang, Blitar II-III")
        self.assertTrue(d["parsed"])
        self.assertEqual(d["mmi_max"], 4)
        self.assertEqual(len(d["entries"]), 2)

        u = parse_usgs_place("123 km SSW of Tobelo, Indonesia")
        self.assertTrue(u["parsed"])
        self.assertEqual(u["direction"], "Selatan-Barat Daya")

        g = parse_gdacs_text("Orange earthquake alert (Magnitude 6.2M, Depth:10km)", "250 thousand people affected")
        self.assertEqual(g["magnitude"], 6.2)
        self.assertEqual(g["depth_km"], 10.0)
        self.assertEqual(g["population"], 250000)

    def test_transform_contract_and_dlx_reasons(self):
        required = {
            "source", "source_id", "event_type", "event_time",
            "lat", "lon", "depth_km", "magnitude",
            "region", "mmi_max", "tsunami", "severity",
        }
        # BMKG live schema
        clean_live, r_live, _ = transform_record({
            "source": "bmkg",
            "format": "json",
            "raw_record": {
                "DateTime": "2025-05-01T03:20:30+00:00",
                "Coordinates": "-8.12,112.45",
                "Magnitude": "6.2",
                "Kedalaman": "10 km",
                "Wilayah": "84 km BaratDaya Kab. Malang",
                "Dirasakan": "III-IV Malang",
            },
        }, now_utc=self.ref_now)
        self.assertIsNone(r_live)
        self.assertEqual(set(clean_live.keys()), required)
        self.assertEqual(clean_live["source_id"], "20250501102030")
        self.assertEqual(clean_live["severity"], "tinggi")

        # BMKG archive schema (darcien/gempa_bumi)
        clean_arsip, r_arsip, meta = transform_record({
            "source": "bmkg",
            "format": "json",
            "raw_record": {
                "earthquakeAt": "2024-12-02T12:40:03.000Z",
                "latitude": -8.11,
                "longitude": 107.1,
                "magnitude": 4.5,
                "depthInKm": 21,
                "locationInIndonesian": "Pusat gempa berada di laut 129 km BaratDaya Kab. Bandung",
                "feltOnStations": "III Bungbulang, II Cikajang",
                "bmkgEarthquakeId": "20241202194003",
            },
        }, now_utc=self.ref_now)
        self.assertIsNone(r_arsip)
        self.assertTrue(meta["wilayah_parsed"] and meta["mmi_parsed"])
        self.assertEqual(clean_arsip["source_id"], "20241202194003")
        self.assertEqual(clean_arsip["mmi_max"], 3)

        # 4 fixed DLX reasons
        self.assertEqual(
            transform_record({"source": "bmkg", "raw_record": {"DateTime": "2029-01-01T00:00:00Z", "Coordinates": "-7,110", "Magnitude": "4.0"}}, now_utc=self.ref_now)[1],
            "waktu_masa_depan",
        )
        self.assertEqual(
            transform_record({"source": "usgs", "raw_record": {"time": "2025-01-01T00:00:00Z", "latitude": "35", "longitude": "139", "mag": "5", "id": "x", "type": "earthquake"}}, now_utc=self.ref_now)[1],
            "luar_wilayah",
        )
        self.assertEqual(
            transform_record({"source": "usgs", "raw_record": {"time": "2025-01-01T00:00:00Z", "latitude": "-7", "longitude": "110", "mag": "3", "id": "y", "type": "quarry blast"}}, now_utc=self.ref_now)[1],
            "bukan_gempa",
        )
        self.assertEqual(
            transform_record({"source": "bmkg", "raw_record": {}}, now_utc=self.ref_now)[1],
            "format_rusak",
        )

        # GDACS non-earthquake preserved
        c_fl, r_fl, _ = transform_record({
            "source": "gdacs",
            "format": "geojson",
            "raw_record": {"eventtype": "FL", "eventid": "99", "fromdate": "2025-05-01T00:00:00Z", "lat": -6.2, "lon": 106.8, "country": "Indonesia", "alertlevel": "Orange"},
        }, now_utc=self.ref_now)
        self.assertIsNone(r_fl)
        self.assertEqual(c_fl["event_type"], "banjir")
        self.assertEqual(c_fl["severity"], "tinggi")

    def test_nlp_real_variants_from_audit(self):
        # Varian Wilayah BMKG asli yang dulu gagal terurai (audit 13 Des 2026)
        cases = {
            "Pusat gempa berada di darat 63 Tenggara Maluku Tengah": "63 km Tenggara Maluku Tengah (Darat)",
            "Pusat gempa berada di laut 74 Km Tenggara, Bonebolango, Gorontalo": "74 km Tenggara Bonebolango, Gorontalo (Laut)",
            "Pusat gempa berada dilaut 125 Tenggara Bitung": "125 km Tenggara Bitung (Laut)",
            "Pusat gempa berada didarat 209 BaratLaut Pulau Karatung": "209 km Barat Laut Pulau Karatung (Darat)",
            "Pusat gempa berada di darat 5 km arah barat-laut Pendolo, Poso": "5 km Barat Laut Pendolo, Poso (Darat)",
            "Pusat gempa berada di darat barat daya Loea, Kolaka Timur": "Barat Daya Loea, Kolaka Timur (Darat)",
            "Pusat gempa berada di laut 33 km Jembrana": "33 km Jembrana (Laut)",
            "Pusat gempa berada di 45 Km Barat Laut Kota Sabang": "45 km Barat Laut Kota Sabang",
        }
        for raw, expected in cases.items():
            w = parse_wilayah(raw)
            self.assertTrue(w["parsed"], raw)
            self.assertEqual(w["formatted"], expected)
        self.assertFalse(parse_wilayah("Kabupaten Tasikmalaya")["parsed"])

        # MMI dengan angka Arab
        d = parse_dirasakan("2 Ciwidey, 2 Banjaran, 3 Cimaung")
        self.assertEqual(d["mmi_max"], 3)
        self.assertEqual(d["entries"][0]["region"], "Ciwidey")

        # GDACS: "from: 18" bukan magnitudo; populasi format asli GDACS
        self.assertIsNone(parse_gdacs_text("Tropical Cyclone X", "in Indonesia from: 18 Apr 2025")["magnitude"])
        self.assertEqual(parse_gdacs_text("Green earthquake (Magnitude 4.5M, Depth:10km) in Indonesia, 10 thousand in 100km.")["population"], 10000)

        # GDACS siklon: magnitudo 0; gempa lepas pantai: wilayah tidak "Earthquake in"
        c_tc, _, _ = transform_record({"source": "gdacs", "raw_record": {
            "eventtype": "TC", "eventid": "1", "fromdate": "2025-04-18T00:00:00", "lat": -10.0, "lon": 120.0,
            "name": "Tropical Cyclone THIRTYONE-25",
            "htmldescription": "Green Tropical Cyclone THIRTYONE-25 in Australia, Indonesia from: 18 Apr 2025  to: 22 Apr 2025 .",
        }}, now_utc=self.ref_now)
        self.assertEqual(c_tc["magnitude"], 0.0)
        c_off, _, meta = transform_record({"source": "gdacs", "raw_record": {
            "eventtype": "EQ", "eventid": "2", "fromdate": "2024-12-27T22:39:57", "lat": -6.0, "lon": 130.0,
            "name": "Earthquake in ", "country": "",
            "htmldescription": "Green M 4.8 Earthquake off-shore at: 27 Dec 2024 22:39:57.",
            "severitydata": {"severity": 4.8, "severitytext": "Magnitude 4.8M, Depth:35km"},
        }}, now_utc=self.ref_now)
        self.assertEqual(c_off["region"], "Lepas pantai")
        self.assertEqual(c_off["magnitude"], 4.8)
        self.assertEqual(c_off["depth_km"], 35.0)
        self.assertTrue(meta["wilayah_parsed"])

        # Extract GDACS: feed global disaring ke kotak Indonesia
        from src.extract_worker import _gdacs_in_bbox
        self.assertFalse(_gdacs_in_bbox({"georss:point": "64.0 -22.0"}))
        self.assertTrue(_gdacs_in_bbox({"georss:point": "-6.95 126.96"}))
        self.assertTrue(_gdacs_in_bbox({}))  # koordinat rusak diteruskan ke Transform

    def test_geospatial_and_lock_order(self):
        dist = haversine_km(-6.2, 106.8, -6.9175, 107.6191)
        self.assertTrue(110.0 <= dist <= 130.0)
        self.assertLess(match_score(5.0, 10.0, 0.1), match_score(100.0, 130.0, 0.7))

        ranges = _month_ranges("2024-12-01", "2026-11-30")
        self.assertEqual(len(ranges), 24)

        mock_cur = MagicMock()
        _lock_window(mock_cur, datetime(2025, 5, 1, 0, 1, 0, tzinfo=timezone.utc))
        locked = [c.args[1][0] for c in mock_cur.execute.call_args_list]
        self.assertEqual(locked, sorted(locked))
        self.assertEqual(len(locked), 2)

    def test_real_dataset_7576_smoke(self):
        data_dir = Path(__file__).resolve().parent.parent / "data" / "raw"
        msgs = load_raw_messages(data_dir)
        self.assertEqual(len(msgs), 7576)

        valid = 0
        rejected = 0
        for _, payload in msgs:
            clean, reason, _ = transform_record(payload, now_utc=self.ref_now)
            if reason is None:
                self.assertIsNotNone(clean)
                valid += 1
            else:
                self.assertIn(reason, {"luar_wilayah", "waktu_masa_depan", "bukan_gempa", "format_rusak"})
                rejected += 1

        self.assertEqual(valid + rejected, 7576)
        self.assertGreater(valid, 7500)


if __name__ == "__main__":
    unittest.main()
