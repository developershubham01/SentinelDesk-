import unittest

from detection import classify, train


class DetectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = train()

    def test_fifth_failure_is_high_or_critical(self):
        result = classify(self.models, 5, 200, True)
        self.assertIn(result["severity"], ("high", "critical"))
        self.assertIn("Repeated login failures from source IP", result["reasons"])

    def test_tenth_failure_is_critical(self):
        self.assertEqual(classify(self.models, 10, 200, True)["severity"], "critical")

    def test_typical_connection(self):
        result = classify(self.models, 0, 20000, False)
        self.assertEqual(result["severity"], "low")
        self.assertGreaterEqual(result["anomaly_score"], 0)


if __name__ == "__main__":
    unittest.main()
