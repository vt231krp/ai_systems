"""Evaluate CardGen against the manually labelled set.

Metrics:
  * category accuracy (family match)
  * colour accuracy (any labelled colour family matched)
  * gender: accuracy where the label is determinate, over-claim rate where it is not
  * unsupported claims per card: unknown brand, invented number, unsupported material
  * validator pass rate, fallback rate, uniqueness, time and cost

Usage:
    uv run python eval/run_eval.py
"""

from __future__ import annotations

import json
from pathlib import Path

import common

OUT = Path("eval")


def main() -> None:
    labels = common.load_labels()
    rows: list[dict] = []

    cat_ok = color_ok = 0
    gender_det = gender_correct = 0
    gender_overclaims = 0
    clean_cards = 0
    validator_pass = 0
    fallbacks = 0
    times: list[float] = []
    costs: list[float] = []
    descriptions: list[str] = []

    for label in labels:
        card = common.load_card(label["stem"])
        if not card:
            print(f"[warn] немає картки для {label['stem']}")
            continue
        attrs = card["attributes"]
        card_body = card["card"]

        model_category = common.category_family((attrs.get("category") or {}).get("value"))
        gt_categories = {common.category_family(c) for c in label["category"]}
        category_hit = model_category in gt_categories
        cat_ok += int(category_hit)

        model_colors = common.color_families((attrs.get("color_primary") or {}).get("value"))
        color_hit = bool(model_colors & set(label["colors"]))
        color_ok += int(color_hit)

        model_gender = (attrs.get("gender") or {}).get("value")
        gender_claim = bool(model_gender)
        if label["gender"] != "unknown":
            gender_det += 1
            gender_correct += int(gender_claim and model_gender == label["gender"])
        elif gender_claim:
            gender_overclaims += 1

        text = common.card_text(card_body)
        brands = common.brands_mentioned(text)
        allowed_brands = set(label["brand"])
        wrong_brand = sorted(b for b in brands if b not in allowed_brands)
        numbers = sorted(common.numbers_in(text))
        material_issue = common.unsupported_material(card_body, label)
        unsupported = bool(wrong_brand or numbers or material_issue)
        clean_cards += int(not unsupported)

        errors = [v for v in card["validation"] if v["severity"] == "error"]
        validator_pass += int(not errors)
        fallbacks += int(card.get("fallback_used", False))

        times.append(sum((card.get("timings") or {}).values()))
        costs.append(float(card.get("cost_usd") or 0))
        descriptions.append(card_body.get("description", ""))

        rows.append(
            {
                "file": label["file"],
                "category_gt": "/".join(label["category"]),
                "category_model": (attrs.get("category") or {}).get("value"),
                "category_ok": int(category_hit),
                "color_gt": "/".join(label["colors"]),
                "color_model": (attrs.get("color_primary") or {}).get("value"),
                "color_ok": int(color_hit),
                "gender_gt": label["gender"],
                "gender_model": model_gender,
                "brand_wrong": ",".join(wrong_brand),
                "numbers": ",".join(numbers),
                "material_issue": material_issue or "",
                "unsupported": int(unsupported),
                "validator_pass": int(not errors),
                "fallback": int(card.get("fallback_used", False)),
                "time_s": round(times[-1], 2),
                "cost_usd": costs[-1],
            }
        )

    n = len(rows)
    pairs = [
        common.jaccard(descriptions[i], descriptions[j])
        for i in range(len(descriptions))
        for j in range(i + 1, len(descriptions))
    ]

    metrics = {
        "n": n,
        "category_accuracy": round(cat_ok / n, 3),
        "color_accuracy": round(color_ok / n, 3),
        "gender_accuracy_on_determinate": round(gender_correct / gender_det, 3) if gender_det else None,
        "gender_overclaim_rate_on_ambiguous": round(gender_overclaims / (n - gender_det), 3) if n - gender_det else None,
        "cards_without_unsupported_claims": round(clean_cards / n, 3),
        "validator_pass_rate": round(validator_pass / n, 3),
        "fallback_rate": round(fallbacks / n, 3),
        "uniqueness_mean_jaccard": round(sum(pairs) / len(pairs), 3),
        "uniqueness_max_jaccard": round(max(pairs), 3),
        "mean_time_s": round(sum(times) / n, 2),
        "median_time_s": round(sorted(times)[n // 2], 2),
        "total_cost_usd": round(sum(costs), 4),
        "cost_per_card_usd": round(sum(costs) / n, 5),
    }

    with (OUT / "results.csv").open("w", newline="", encoding="utf-8") as fh:
        import csv

        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    (OUT / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")

    print(json.dumps(metrics, ensure_ascii=False, indent=2))
    print(f"\n-> {OUT/'results.csv'}")


if __name__ == "__main__":
    main()
