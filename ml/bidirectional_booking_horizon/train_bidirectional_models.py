from pathlib import Path
import json
import warnings

import joblib
import numpy as np
import pandas as pd
import sklearn
from pandas.api.types import is_string_dtype
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


warnings.filterwarnings("ignore", category=FutureWarning)
BASE = Path(__file__).resolve().parent
DATA_PATH = BASE / "Booking_Snapshots.csv"
TARGET = "Actual_Passengers"
SEED = 20261207
DIRECTIONS = ("Outbound", "Return")
HORIZONS = ("48h", "24h", "12h", "6h", "1h")
EXCLUDED = {
    "Snapshot_ID",
    "Trip_ID",
    "Snapshot_Time",
    "Split",
    TARGET,
    "Booking_Growth_Rate",
}


def engineer(frame: pd.DataFrame, feature_columns: list[str]) -> pd.DataFrame:
    features = frame[feature_columns].copy()
    departure = pd.to_datetime(features["Departure_Time"], format="%H:%M", errors="coerce")
    features["Departure_Time_Minutes"] = departure.dt.hour * 60 + departure.dt.minute
    features["Departure_Hour"] = departure.dt.hour
    features = features.drop(columns=["Departure_Time"])

    eligible = features["Eligible_Students"].clip(lower=1)
    booked = features["Current_Booked_Count"].clip(lower=1)
    features["Confirmed_Rate"] = features["Current_Confirmed_Count"] / eligible
    features["Cancelled_Rate"] = features["Current_Cancelled_Count"] / booked
    features["Bookings_Per_Eligible"] = features["Current_Booked_Count"] / eligible
    features["Remaining_Rate"] = features["Remaining_Eligible_Students"] / eligible
    features["Net_Booking_Rate"] = features["Net_Bookings_Change"] / eligible
    features["Velocity_per_Eligible"] = features["Booking_Velocity"] / eligible
    features["Lecture_Load_Rate"] = features["Relevant_Lecture_Students"] / eligible
    features["Route_Time"] = features["Route_ID"].astype(str) + "__" + features["Departure_Hour"].astype(str)
    features["Phase_Exam"] = features["Academic_Phase"].astype(str) + "__" + features["Is_Exam_Period"].astype(str)
    features["Direction_Horizon"] = features["Direction"].astype(str) + "__" + features["Forecast_Horizon_Category"].astype(str)
    features["Historical_No_Show_Rate"] = features["Historical_No_Show_Rate"].clip(0, 1)
    return features


def make_pipeline(feature_frame: pd.DataFrame) -> Pipeline:
    categorical = [column for column in feature_frame.columns if is_string_dtype(feature_frame[column])]
    numeric = [column for column in feature_frame.columns if column not in categorical]
    encoder = OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    preprocess = ColumnTransformer([
        ("num", Pipeline([
            ("imputer", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
        ]), numeric),
        ("cat", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", encoder),
        ]), categorical),
    ])
    model = HistGradientBoostingRegressor(
        max_iter=500,
        learning_rate=0.035,
        max_leaf_nodes=31,
        l2_regularization=2,
        random_state=SEED,
    )
    return Pipeline([("preprocess", preprocess), ("model", model)])


def metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float]:
    return {
        "MAE": float(mean_absolute_error(actual, predicted)),
        "RMSE": float(mean_squared_error(actual, predicted) ** 0.5),
        "R2": float(r2_score(actual, predicted)),
    }


def main() -> None:
    data = pd.read_csv(DATA_PATH, encoding="utf-8-sig")
    feature_columns = [column for column in data.columns if column not in EXCLUDED]
    train = data[data["Split"].eq("Train")].copy()
    validation = data[data["Split"].eq("Validation")].copy()
    test = data[data["Split"].eq("Test")].copy()

    x_train = engineer(train, feature_columns)
    x_validation = engineer(validation, feature_columns)
    x_test = engineer(test, feature_columns)
    y_train = train[TARGET].to_numpy()
    y_validation = validation[TARGET].to_numpy()
    y_test = test[TARGET].to_numpy()

    validation_predictions = np.zeros(len(validation))
    test_predictions = np.zeros(len(test))
    models: dict[str, Pipeline] = {}
    rows: list[dict[str, object]] = []

    for direction in DIRECTIONS:
        for horizon in HORIZONS:
            train_mask = train["Direction"].eq(direction) & train["Forecast_Horizon_Category"].eq(horizon)
            validation_mask = validation["Direction"].eq(direction) & validation["Forecast_Horizon_Category"].eq(horizon)
            test_mask = test["Direction"].eq(direction) & test["Forecast_Horizon_Category"].eq(horizon)

            model = make_pipeline(x_train)
            model.fit(x_train.loc[train_mask.to_numpy()], y_train[train_mask.to_numpy()])
            key = f"{direction}__{horizon}"
            models[key] = model
            validation_predictions[validation_mask.to_numpy()] = model.predict(x_validation.loc[validation_mask.to_numpy()])
            test_predictions[test_mask.to_numpy()] = model.predict(x_test.loc[test_mask.to_numpy()])

            for split_name, frame, actual, predicted in (
                ("Validation", validation, y_validation, validation_predictions),
                ("Test", test, y_test, test_predictions),
            ):
                direction_mask = frame["Direction"].eq(direction).to_numpy()
                horizon_mask = frame["Forecast_Horizon_Category"].eq(horizon).to_numpy()
                subset = direction_mask & horizon_mask
                rows.append({
                    "Model": "Direction_Horizon_HGB",
                    "Set": split_name,
                    "Direction": direction,
                    "Horizon": horizon,
                    **metrics(actual[subset], predicted[subset]),
                })

    for split_name, frame, actual, predicted in (
        ("Validation", validation, y_validation, validation_predictions),
        ("Test", test, y_test, test_predictions),
    ):
        for direction in (*DIRECTIONS, "All"):
            for horizon in ("All", *HORIZONS):
                subset = np.ones(len(frame), dtype=bool)
                if direction != "All":
                    subset &= frame["Direction"].eq(direction).to_numpy()
                if horizon != "All":
                    subset &= frame["Forecast_Horizon_Category"].eq(horizon).to_numpy()
                rows.append({
                    "Model": "Direction_Horizon_HGB",
                    "Set": split_name,
                    "Direction": direction,
                    "Horizon": horizon,
                    **metrics(actual[subset], predicted[subset]),
                })

    joblib.dump(models, BASE / "direction_horizon_models.joblib")
    metrics_frame = pd.DataFrame(rows).drop_duplicates(
        subset=["Set", "Direction", "Horizon"],
        keep="last",
    )
    metrics_frame.to_csv(BASE / "bidirectional_model_metrics_regenerated.csv", index=False)

    predictions = pd.DataFrame({
        "Snapshot_ID": test["Snapshot_ID"].to_numpy(),
        "Trip_ID": test["Trip_ID"].to_numpy(),
        "Direction": test["Direction"].to_numpy(),
        "Forecast_Horizon_Category": test["Forecast_Horizon_Category"].to_numpy(),
        "Actual_Passengers": y_test,
        "Predicted": test_predictions,
    })
    predictions.to_csv(BASE / "bidirectional_test_predictions_regenerated.csv", index=False, encoding="utf-8-sig")

    overall = metrics_frame[
        metrics_frame["Set"].eq("Test")
        & metrics_frame["Direction"].eq("All")
        & metrics_frame["Horizon"].eq("All")
    ].iloc[0]
    metadata = {
        "model": "Direction_Horizon_HGB",
        "status": "RECOMMENDED",
        "target": TARGET,
        "sklearn_version": sklearn.__version__,
        "directions": list(DIRECTIONS),
        "horizons": list(HORIZONS),
        "overall_test": {
            "MAE": float(overall["MAE"]),
            "RMSE": float(overall["RMSE"]),
            "R2": float(overall["R2"]),
        },
        "excluded_columns": sorted(EXCLUDED),
        "dataset": {
            "file": "Booking_Snapshots.csv",
            "snapshots": int(len(data)),
            "trips": int(data["Trip_ID"].nunique()),
        },
    }
    (BASE / "model_metadata.json").write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(json.dumps(metadata, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
