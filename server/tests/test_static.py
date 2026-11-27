from pathlib import Path
import re
import unittest

from server.app import create_app


ROOT = Path(__file__).resolve().parents[2]


class StaticAppTest(unittest.TestCase):
    def setUp(self):
        self.app = create_app({"APP_ENV": "test", "OCR_PROVIDER": "mock"})
        self.client = self.app.test_client()

    def test_serves_zhangdou_index(self):
        response = self.client.get("/")
        explicit = self.client.get("/index.html")
        self.addCleanup(response.close)
        self.addCleanup(explicit.close)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(explicit.status_code, 200)
        self.assertIn("账豆", response.get_data(as_text=True))

    def test_serves_manifest_and_modules(self):
        manifest = self.client.get("/manifest.webmanifest")
        module = self.client.get("/js/model.js")
        self.addCleanup(manifest.close)
        self.addCleanup(module.close)

        self.assertEqual(manifest.status_code, 200)
        self.assertEqual(manifest.json["short_name"], "账豆")
        self.assertEqual(module.status_code, 200)
        self.assertIn("export function", module.get_data(as_text=True))

    def test_service_worker_does_not_cache_old_ocr_assets(self):
        source = (ROOT / "sw.js").read_text(encoding="utf-8")

        self.assertNotIn("vendor/tesseract", source)
        self.assertIn('url.pathname.startsWith("/api/")', source)

    def test_gallery_and_camera_have_separate_image_inputs(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        gallery = re.search(r"<input[^>]*id=\"galleryInput\"[^>]*>", html)
        camera = re.search(r"<input[^>]*id=\"cameraInput\"[^>]*>", html)

        self.assertIsNotNone(gallery)
        self.assertIsNotNone(camera)
        self.assertNotIn("capture=", gallery.group(0))
        self.assertIn("multiple", gallery.group(0))
        self.assertIn('capture="environment"', camera.group(0))

    def test_server_source_and_docs_are_not_public_static_files(self):
        source = self.client.get("/server/app.py")
        docs = self.client.get("/README.md")

        self.assertEqual(source.status_code, 404)
        self.assertEqual(docs.status_code, 404)

    def test_responses_include_basic_security_headers(self):
        response = self.client.get("/")
        self.addCleanup(response.close)

        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response.headers["Referrer-Policy"], "no-referrer")
        self.assertIn("default-src 'self'", response.headers["Content-Security-Policy"])

    def test_api_responses_are_not_cached(self):
        response = self.client.get("/api/health")
        self.addCleanup(response.close)

        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_production_configuration_fails_fast(self):
        with self.assertRaisesRegex(RuntimeError, "production"):
            create_app(
                {
                    "APP_ENV": "production",
                    "OCR_PROVIDER": "",
                    "OCR_ACCESS_TOKEN": "",
                }
            )


if __name__ == "__main__":
    unittest.main()
