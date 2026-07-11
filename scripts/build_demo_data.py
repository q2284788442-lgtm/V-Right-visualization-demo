from __future__ import annotations

import argparse
import json
import math
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd


LEFT_WINDOW = 20
RIGHT_WINDOW = 20
LOCAL_RADIUS = 2
MIN_ARM_BARS = 3
MIN_RIGHT_AVAILABLE = 10
MIN_AMPLITUDE_FLOOR = 0.001
VOL_MULTIPLIER = 2.0
MIN_EFFICIENCY = 0.55
MIN_SYMMETRY = 0.35
NMS_DISTANCE = 8

INDEXES = {
    "000001.XSHG": {
        "name": "上证指数",
        "file": "000001_1m_20190101_20260709.csv",
        "slug": "000001",
    },
    "000852.XSHG": {
        "name": "中证1000",
        "file": "000852_1m_20190101_20260709.csv",
        "slug": "000852",
    },
    "399006.XSHE": {
        "name": "创业板指",
        "file": "399006_1m_20190101_20260709.csv",
        "slug": "399006",
    },
}


def path_efficiency(values: np.ndarray) -> float:
    travel = float(np.abs(np.diff(values)).sum())
    return float(abs(values[-1] - values[0]) / travel) if travel > 0 else 0.0


def candidates(values: np.ndarray, kind: str) -> list[dict]:
    found: list[dict] = []
    n = len(values)
    for pivot in range(MIN_ARM_BARS, n - MIN_RIGHT_AVAILABLE):
        local = values[max(0, pivot - LOCAL_RADIUS) : min(n, pivot + LOCAL_RADIUS + 1)]
        if kind == "V":
            if values[pivot] != local.min():
                continue
            left_start = max(0, pivot - LEFT_WINDOW)
            right_end = min(n, pivot + RIGHT_WINDOW + 1)
            left_pos = left_start + int(np.argmax(values[left_start:pivot]))
            right_pos = pivot + 1 + int(np.argmax(values[pivot + 1 : right_end]))
            pivot_value = values[pivot]
            left_amp = float((values[left_pos] - pivot_value) / values[left_pos])
            right_amp = float((values[right_pos] - pivot_value) / pivot_value)
        else:
            if values[pivot] != local.max():
                continue
            left_start = max(0, pivot - LEFT_WINDOW)
            right_end = min(n, pivot + RIGHT_WINDOW + 1)
            left_pos = left_start + int(np.argmin(values[left_start:pivot]))
            right_pos = pivot + 1 + int(np.argmin(values[pivot + 1 : right_end]))
            pivot_value = values[pivot]
            left_amp = float((pivot_value - values[left_pos]) / values[left_pos])
            right_amp = float((pivot_value - values[right_pos]) / pivot_value)

        left_duration = pivot - left_pos
        right_duration = right_pos - pivot
        if left_duration < MIN_ARM_BARS or right_duration < MIN_ARM_BARS:
            continue

        left_eff = path_efficiency(values[left_pos : pivot + 1])
        right_eff = path_efficiency(values[pivot : right_pos + 1])
        symmetry = min(left_amp, right_amp) / max(left_amp, right_amp)
        found.append(
            {
                "kind": kind,
                "pivot": pivot,
                "left": left_pos,
                "right": right_pos,
                "leftAmp": left_amp,
                "rightAmp": right_amp,
                "leftDuration": left_duration,
                "rightDuration": right_duration,
                "leftEff": left_eff,
                "rightEff": right_eff,
                "symmetry": symmetry,
                "minAmp": min(left_amp, right_amp),
            }
        )
    return found


def load_frame(path: Path) -> pd.DataFrame:
    frame = pd.read_csv(path, encoding="utf-8-sig", parse_dates=["datetime"])
    required = {"datetime", "code", "open", "high", "low", "close", "volume"}
    missing = required.difference(frame.columns)
    if missing:
        raise ValueError(f"{path.name} 缺少字段: {sorted(missing)}")
    frame = frame.sort_values("datetime").reset_index(drop=True)
    frame["high"] = frame[["open", "high", "low", "close"]].max(axis=1)
    frame["low"] = frame[["open", "high", "low", "close"]].min(axis=1)
    frame["date"] = frame["datetime"].dt.normalize()
    frame["session"] = np.where(frame["datetime"].dt.hour < 12, "AM", "PM")
    frame["session_pos"] = frame.groupby(["date", "session"], sort=False).cumcount()
    frame["day_pos"] = frame.groupby("date", sort=False).cumcount()
    frame["ret1"] = frame.groupby(["date", "session"], sort=False)["close"].pct_change(
        fill_method=None
    )
    daily_sigma = frame.groupby("date", sort=False)["ret1"].std()
    volatility = daily_sigma.rolling(20, min_periods=10).median().shift(1)
    threshold = (VOL_MULTIPLIER * volatility * math.sqrt(10.0)).clip(
        lower=MIN_AMPLITUDE_FLOOR
    )
    frame["threshold"] = frame["date"].map(threshold)
    return frame


def detect_day_events(day: pd.DataFrame) -> list[dict]:
    result: list[dict] = []
    for session, group in day.groupby("session", sort=False):
        threshold = float(group["threshold"].iloc[0])
        if not np.isfinite(threshold):
            continue
        values = group["close"].to_numpy(dtype=float)
        day_positions = group["day_pos"].to_numpy(dtype=int)
        times = group["datetime"].dt.strftime("%H:%M").to_numpy()
        for kind in ("V", "INV_V"):
            valid = []
            for event in candidates(values, kind):
                if (
                    event["minAmp"] < threshold
                    or event["leftEff"] < MIN_EFFICIENCY
                    or event["rightEff"] < MIN_EFFICIENCY
                    or event["symmetry"] < MIN_SYMMETRY
                ):
                    continue
                event["threshold"] = threshold
                event["score"] = (
                    event["minAmp"]
                    / threshold
                    * math.sqrt(event["leftEff"] * event["rightEff"])
                    * event["symmetry"]
                )
                valid.append(event)

            kept: list[dict] = []
            kept_pivots: list[int] = []
            for event in sorted(valid, key=lambda item: item["score"], reverse=True):
                if all(abs(event["pivot"] - old) > NMS_DISTANCE for old in kept_pivots):
                    kept.append(event)
                    kept_pivots.append(event["pivot"])

            for event in sorted(kept, key=lambda item: item["pivot"]):
                left = int(event["left"])
                pivot = int(event["pivot"])
                right = int(event["right"])
                result.append(
                    {
                        "id": f"{session}-{kind}-{times[pivot]}",
                        "kind": kind,
                        "session": session,
                        "left": int(day_positions[left]),
                        "pivot": int(day_positions[pivot]),
                        "right": int(day_positions[right]),
                        "leftTime": str(times[left]),
                        "pivotTime": str(times[pivot]),
                        "rightTime": str(times[right]),
                        "leftAmp": round(event["leftAmp"] * 100.0, 4),
                        "rightAmp": round(event["rightAmp"] * 100.0, 4),
                        "leftDuration": event["leftDuration"],
                        "rightDuration": event["rightDuration"],
                        "leftEff": round(event["leftEff"] * 100.0, 2),
                        "rightEff": round(event["rightEff"] * 100.0, 2),
                        "symmetry": round(event["symmetry"] * 100.0, 2),
                        "threshold": round(threshold * 100.0, 4),
                        "score": round(event["score"], 4),
                    }
                )
    return result


def compact_day(day: pd.DataFrame) -> dict:
    bars = []
    for row in day.itertuples(index=False):
        bars.append(
            [
                row.datetime.strftime("%H:%M"),
                round(float(row.open), 4),
                round(float(row.high), 4),
                round(float(row.low), 4),
                round(float(row.close), 4),
                int(max(0.0, float(row.volume))),
            ]
        )
    threshold = day["threshold"].iloc[0]
    return {
        "bars": bars,
        "events": detect_day_events(day),
        "threshold": round(float(threshold) * 100.0, 4) if np.isfinite(threshold) else None,
    }


def build_index(code: str, spec: dict, data_dir: Path, output_dir: Path) -> dict:
    frame = load_frame(data_dir / spec["file"])
    target = output_dir / spec["slug"]
    target.mkdir(parents=True, exist_ok=True)
    dates: list[str] = []
    event_dates: list[str] = []
    total_v = 0
    total_inv = 0

    for year, year_frame in frame.groupby(frame["datetime"].dt.year, sort=True):
        days: dict[str, dict] = {}
        for date, day in year_frame.groupby("date", sort=True):
            key = pd.Timestamp(date).strftime("%Y-%m-%d")
            payload = compact_day(day.reset_index(drop=True))
            days[key] = payload
            dates.append(key)
            if payload["events"]:
                event_dates.append(key)
            total_v += sum(event["kind"] == "V" for event in payload["events"])
            total_inv += sum(event["kind"] == "INV_V" for event in payload["events"])

        year_payload = {
            "code": code,
            "name": spec["name"],
            "year": int(year),
            "days": days,
        }
        (target / f"{year}.json").write_text(
            json.dumps(year_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    return {
        "code": code,
        "slug": spec["slug"],
        "name": spec["name"],
        "dates": dates,
        "eventDates": event_dates,
        "counts": {"V": total_v, "INV_V": total_inv, "total": total_v + total_inv},
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)

    manifest = {
        "title": "指数V反形态演示",
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "indices": [],
    }
    for code, spec in INDEXES.items():
        print(f"构建 {spec['name']} ...", flush=True)
        manifest["indices"].append(build_index(code, spec, args.data_dir, args.output_dir))

    all_dates = sorted({date for item in manifest["indices"] for date in item["dates"]})
    manifest["range"] = {"min": all_dates[0], "max": all_dates[-1]}
    (args.output_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    total = sum(item["counts"]["total"] for item in manifest["indices"])
    print(f"完成：{len(all_dates)} 个交易日，{total} 个形态事件", flush=True)


if __name__ == "__main__":
    main()
