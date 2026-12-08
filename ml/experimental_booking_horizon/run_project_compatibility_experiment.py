from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder


BASE = Path(__file__).resolve().parent
ML_DIR = BASE.parent
RAW_DATA = ML_DIR / "synthetic_university_bus_trips_raw.csv"
TEST_FRACTION = 0.2
TARGET = "actual_passengers"
SEED = 20261204
HGB_PARAMS = {
    "max_iter": 500,
    "learning_rate": 0.035,
    "max_leaf_nodes": 31,
    "l2_regularization": 2.0,
    "random_state": SEED,
    "early_stopping": False,
}

NUMERIC = [
    "capacity",
    "booked_students",
    "bookings_24h_before",
    "bookings_6h_before",
    "last_minute_bookings",
    "cancellations_before_trip",
    "is_exam_period",
    "is_midterm_period",
    "is_holiday",
    "is_event_day",
    "temperature",
    "rain_probability",
    "departure_hour",
    "day_of_week",
    "month",
    "fill_rate",
    "late_booking_momentum",
    "route_prev_passengers",
    "route_roll3_passengers",
    "route_roll7_passengers",
    "route_slot_prev_passengers",
]
CATEGORICAL = ["route", "pickup_location", "semester", "class_day_intensity", "weather"]
FINAL_FEATURES = NUMERIC + CATEGORICAL
HORIZON_NUMERIC = [
    "capacity",
    "is_exam_period",
    "is_midterm_period",
    "is_holiday",
    "is_event_day",
    "departure_hour",
    "day_of_week",
    "month",
    "route_prev_passengers",
    "route_roll3_passengers",
    "route_roll7_passengers",
    "route_slot_prev_passengers",
]
HORIZON_CATEGORICAL = ["route", "pickup_location", "semester", "class_day_intensity"]
HORIZON_SHARED = HORIZON_NUMERIC + HORIZON_CATEGORICAL
HORIZON_FEATURES = {
    "24h": HORIZON_SHARED + ["bookings_24h_before"],
    "6h": HORIZON_SHARED
    + ["bookings_24h_before", "bookings_6h_before", "late_booking_momentum"],
}


def parse_date(value: object) -> pd.Timestamp:
    value = str(value).strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return pd.to_datetime(value, format="%Y-%m-%d", errors="coerce")
    if re.fullmatch(r"\d{2}-\d{2}-\d{4}", value):
        return pd.to_datetime(value, format="%m-%d-%Y", errors="coerce")
    if re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}", value):
        return pd.to_datetime(value, format="%d/%m/%Y", errors="coerce")
    return pd.NaT


def parse_hour(value: object) -> float:
    value = str(value).strip().upper()
    fmt = "%I:%M %p" if value.endswith(("AM", "PM")) else "%H:%M"
    parsed = pd.to_datetime(value, format=fmt, errors="coerce")
    return np.nan if pd.isna(parsed) else parsed.hour + parsed.minute / 60


def clean_raw(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.copy().drop_duplicates()
    if "trip_id" in frame:
        frame = frame.drop_duplicates(subset="trip_id", keep="first")

    frame["date"] = frame["date"].map(parse_date)
    frame = frame.dropna(subset=["date"])
    frame["departure_hour"] = frame["departure_time"].map(parse_hour)
    frame = frame.dropna(subset=["departure_hour"])
    frame["route"] = (
        frame["route"]
        .astype(str)
        .str.strip()
        .str.upper()
        .str.replace(r"[\s_]+", "_", regex=True)
        .str.title()
    )
    for column in ["weather", "pickup_location", "class_day_intensity", "semester"]:
        frame[column] = frame[column].astype("string").str.strip().str.title()
        frame[column] = frame[column].astype(object).where(frame[column].notna(), np.nan)

    frame["temperature"] = frame["temperature"].where(frame["temperature"].between(5, 45))
    frame["rain_probability"] = frame["rain_probability"].clip(0, 100)
    frame["booked_students"] = np.minimum(frame["booked_students"], frame["capacity"])
    for column in ["bookings_24h_before", "bookings_6h_before"]:
        ratio = (frame[column] / frame["booked_students"]).replace(
            [np.inf, -np.inf], np.nan
        ).median()
        frame[column] = frame[column].fillna((frame["booked_students"] * ratio).round())

    if TARGET in frame:
        frame[TARGET] = pd.to_numeric(frame[TARGET], errors="coerce")
        frame = frame[frame[TARGET].isna() | frame[TARGET].between(0, frame["capacity"])]
    return frame.sort_values(["date", "departure_hour", "route"]).reset_index(drop=True)


def build_features(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.copy()
    frame["day_of_week"] = frame["date"].dt.day_of_week
    frame["month"] = frame["date"].dt.month
    frame["fill_rate"] = frame["booked_students"] / frame["capacity"]
    frame["late_booking_momentum"] = (
        frame["bookings_6h_before"] - frame["bookings_24h_before"]
    )
    by_route = frame.groupby("route")[TARGET]
    frame["route_prev_passengers"] = by_route.shift(1)
    frame["route_roll3_passengers"] = by_route.transform(
        lambda values: values.shift(1).rolling(3, min_periods=1).mean()
    )
    frame["route_roll7_passengers"] = by_route.transform(
        lambda values: values.shift(1).rolling(7, min_periods=1).mean()
    )
    frame["route_slot_prev_passengers"] = frame.groupby(
        ["route", "departure_hour"]
    )[TARGET].shift(1)
    return frame


def make_pipeline(
    numeric_features: list[str], categorical_features: list[str]
) -> Pipeline:
    preprocessor = ColumnTransformer(
        [
            ("num", SimpleImputer(strategy="median"), numeric_features),
            (
                "cat",
                Pipeline(
                    [
                        ("impute", SimpleImputer(strategy="constant", fill_value="Unknown")),
                        ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
                    ]
                ),
                categorical_features,
            ),
        ]
    )
    return Pipeline(
        [
            ("prep", preprocessor),
            ("model", HistGradientBoostingRegressor(**HGB_PARAMS)),
        ]
    )


def evaluate(
    actual: np.ndarray, predicted: np.ndarray, capacity: np.ndarray
) -> dict[str, float]:
    clipped = np.clip(predicted, 0, capacity)
    return {
        "MAE": float(mean_absolute_error(actual, clipped)),
        "RMSE": float(np.sqrt(mean_squared_error(actual, clipped))),
        "R2": float(r2_score(actual, clipped)),
        "WAPE_%": float(np.abs(actual - clipped).sum() / actual.sum() * 100),
        "Within_3_passengers_%": float((np.abs(actual - clipped) <= 3).mean() * 100),
    }


def train_and_predict(
    train: pd.DataFrame,
    test: pd.DataFrame,
    features: list[str],
    numeric: list[str],
    categorical: list[str],
) -> tuple[Pipeline, np.ndarray]:
    model = make_pipeline(numeric, categorical)
    model.fit(train[features], train[TARGET])
    predictions = model.predict(test[features])
    return model, predictions


def main() -> None:
    if not RAW_DATA.is_file():
        raise FileNotFoundError(f"Project training data not found: {RAW_DATA}")

    raw = pd.read_csv(RAW_DATA)
    required = {
        "trip_id",
        "date",
        "departure_time",
        "route",
        "capacity",
        "bookings_24h_before",
        "bookings_6h_before",
        TARGET,
    }
    missing = sorted(required.difference(raw.columns))
    if missing:
        raise ValueError(f"Project dataset is missing required columns: {missing}")

    raw_horizon_bookings = raw.drop_duplicates().drop_duplicates(
        subset="trip_id", keep="first"
    )[
        ["trip_id", "bookings_24h_before", "bookings_6h_before"]
    ].copy()
    clean = clean_raw(raw)
    data = build_features(clean)
    data = data.dropna(subset=["route_prev_passengers", TARGET]).reset_index(drop=True)
    split = int(len(data) * (1 - TEST_FRACTION))
    train, test = data.iloc[:split].copy(), data.iloc[split:].copy()
    if train.empty or test.empty:
        raise ValueError("The chronological training/test split produced an empty partition.")

    model_artifacts: dict[str, Pipeline] = {}
    predictions: dict[str, np.ndarray] = {}
    metrics: dict[str, dict[str, float]] = {}
    capacity = test["capacity"].to_numpy(dtype=float)
    actual = test[TARGET].to_numpy(dtype=float)

    final_model, final_pred = train_and_predict(
        train, test, FINAL_FEATURES, NUMERIC, CATEGORICAL
    )
    model_artifacts["final_features"] = final_model
    predictions["hgb_final_features"] = np.clip(final_pred, 0, capacity)
    metrics["HGB_final_features"] = evaluate(actual, final_pred, capacity)

    for horizon, features in HORIZON_FEATURES.items():
        horizon_data = data.merge(
            raw_horizon_bookings,
            on="trip_id",
            how="left",
            suffixes=("", "_raw"),
            validate="one_to_one",
        )
        for column in ["bookings_24h_before", "bookings_6h_before"]:
            raw_column = f"{column}_raw"
            horizon_data[column] = horizon_data[raw_column]
            horizon_data = horizon_data.drop(columns=raw_column)
        horizon_data["late_booking_momentum"] = (
            horizon_data["bookings_6h_before"] - horizon_data["bookings_24h_before"]
        )
        horizon_train = horizon_data.iloc[:split]
        horizon_test = horizon_data.iloc[split:]
        model, horizon_pred = train_and_predict(
            horizon_train,
            horizon_test,
            features,
            HORIZON_NUMERIC + [
                feature
                for feature in features
                if feature in {"bookings_24h_before", "bookings_6h_before", "late_booking_momentum"}
            ],
            HORIZON_CATEGORICAL,
        )
        model_artifacts[horizon] = model
        prediction_key = f"hgb_{horizon}"
        predictions[prediction_key] = np.clip(horizon_pred, 0, capacity)
        metrics[f"HGB_{horizon}"] = evaluate(actual, horizon_pred, capacity)

        raw_count = horizon_test[f"bookings_{horizon}_before"].to_numpy(dtype=float)
        train_count = horizon_train[f"bookings_{horizon}_before"].to_numpy(dtype=float)
        median_count = float(np.nanmedian(train_count))
        if not np.isfinite(median_count):
            raise ValueError(f"No valid training booking counts are available for {horizon}.")
        baseline_pred = np.where(np.isfinite(raw_count), raw_count, median_count)
        predictions[f"bookings_at_{horizon}_baseline"] = np.clip(baseline_pred, 0, capacity)
        metrics[f"Bookings_at_{horizon}_baseline"] = evaluate(actual, baseline_pred, capacity)

    reference_predictions: dict[str, pd.DataFrame] = {}
    for key, filename in [
        ("random_forest", "test_predictions_rf.csv"),
        ("xgboost", "test_predictions_xgb.csv"),
    ]:
        reference = pd.read_csv(ML_DIR / filename)
        if reference["trip_id"].tolist() != test["trip_id"].tolist():
            raise AssertionError(f"{filename} does not match the recreated chronological test rows.")
        if not np.array_equal(
            reference[TARGET].to_numpy(dtype=float), actual
        ):
            raise AssertionError(f"{filename} has different actual test targets.")
        reference_predictions[key] = reference

    prediction_frame = test[
        [
            "trip_id",
            "date",
            "route",
            "departure_hour",
            "capacity",
            "booked_students",
            "bookings_24h_before",
            "bookings_6h_before",
            TARGET,
        ]
    ].copy()
    prediction_frame["bookings_24h_before"] = raw_horizon_bookings.set_index("trip_id")[
        "bookings_24h_before"
    ].reindex(prediction_frame["trip_id"]).to_numpy()
    prediction_frame["bookings_6h_before"] = raw_horizon_bookings.set_index("trip_id")[
        "bookings_6h_before"
    ].reindex(prediction_frame["trip_id"]).to_numpy()
    for model_name, reference in reference_predictions.items():
        prediction_frame[f"{model_name}_prediction"] = reference[
            "predicted_passengers"
        ].to_numpy()
        metrics[model_name] = json.loads(
            (ML_DIR / f"metrics_{model_name}.json").read_text(encoding="utf-8")
        )["metrics"]
    for name, values in predictions.items():
        prediction_frame[name] = values

    start_date = test["date"].min().date().isoformat()
    end_date = test["date"].max().date().isoformat()
    report = {
        "experiment": "Project compatibility test for HistGradientBoosting horizon model",
        "status": "EXPERIMENTAL",
        "production_enabled": False,
        "dataset": {
            "file": "ml/synthetic_university_bus_trips_raw.csv",
            "kind": "synthetic project data",
            "rows_raw": int(len(raw)),
            "rows_clean": int(len(clean)),
            "rows_with_features": int(len(data)),
            "train_rows": int(len(train)),
            "test_rows": int(len(test)),
            "train_period": [
                train["date"].min().date().isoformat(),
                train["date"].max().date().isoformat(),
            ],
            "test_period": [start_date, end_date],
            "split": "Chronological final 20%; identical trip IDs to the project RF/XGBoost test set.",
        },
        "method": {
            "estimator": "HistGradientBoostingRegressor",
            "hyperparameters": HGB_PARAMS,
            "selection": "Fixed to the HGB parameters in the supplied model notebook; no test-set tuning.",
            "final_features": "Same engineered feature set used by the project RF/XGBoost notebooks.",
            "horizons_tested": ["24h", "6h"],
            "horizon_input_rule": (
                "Use only booking counts available at the named horizon plus static trip/calendar "
                "features and prior-trip history; missing booking snapshots are imputed from training "
                "data, not from final booked counts."
            ),
            "horizon_comparison_caveat": (
                "The 24h/6h models have less information than the final-feature RF/XGBoost benchmark, "
                "so their errors are not an apples-to-apples model ranking."
            ),
        },
        "metrics": metrics,
        "supplied_artifact": {
            "artifact": "best_horizon_models.joblib",
            "saved_scikit_learn": "1.6.1",
            "active_scikit_learn": sklearn.__version__,
            "load_result": (
                "Not usable directly: artifact feature schema is snapshot-level and differs from "
                "the project data; loading under the current version also fails with "
                "AttributeError for _RemainderColsList."
            ),
        },
        "outputs": {
            "predictions": "project_hgb_test_predictions.csv",
            "models": "project_hgb_models.joblib",
        },
        "runtime": {
            "python": sys.version.split()[0],
            "scikit_learn": sklearn.__version__,
        },
    }

    (BASE / "project_compatibility_report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    prediction_frame.to_csv(BASE / "project_hgb_test_predictions.csv", index=False)
    joblib.dump(model_artifacts, BASE / "project_hgb_models.joblib")

    print(f"rows: train={len(train)}, test={len(test)}, period={start_date} to {end_date}")
    for model_name, result in metrics.items():
        print(
            f"{model_name}: MAE={result['MAE']:.4f}, RMSE={result['RMSE']:.4f}, "
            f"R2={result['R2']:.4f}, WAPE={result['WAPE_%']:.2f}%, "
            f"within3={result['Within_3_passengers_%']:.2f}%"
        )
    print(f"saved: {BASE / 'project_compatibility_report.json'}")
    print(f"saved: {BASE / 'project_hgb_test_predictions.csv'}")
    print(f"saved: {BASE / 'project_hgb_models.joblib'}")


if __name__ == "__main__":
    main()
