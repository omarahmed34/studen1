from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score


BASE = Path(__file__).resolve().parent
HORIZONS = ("48h", "24h", "12h", "6h", "1h")
EXCLUDED = {
    "Snapshot_ID",
    "Trip_ID",
    "Snapshot_Time",
    "Split",
    "Actual_Passengers",
    "Booking_Growth_Rate",
}


def make_features(frame: pd.DataFrame, feature_columns: list[str]) -> pd.DataFrame:
    features = frame[feature_columns].copy()
    if "Departure_Time" in features.columns:
        parsed = pd.to_datetime(features["Departure_Time"], format="%H:%M", errors="coerce")
        features["Departure_Time_Minutes"] = parsed.dt.hour * 60 + parsed.dt.minute
        features["Departure_Hour"] = parsed.dt.hour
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
    features["Route_Time"] = (
        features["Route_ID"].astype(str) + "__" + features["Departure_Hour"].astype(str)
    )
    features["Phase_Exam"] = (
        features["Academic_Phase"].astype(str)
        + "__"
        + features["Is_Exam_Period"].astype(str)
    )
    features["Horizon_Interaction"] = (
        features["Forecast_Horizon_Category"].astype(str)
        + "__"
        + features["Route_ID"].astype(str)
    )
    if "Historical_No_Show_Rate" in features.columns:
        features["Historical_No_Show_Rate"] = features["Historical_No_Show_Rate"].clip(0, 1)
    return features


def main() -> None:
    if sklearn.__version__ != "1.6.1":
        raise RuntimeError(
            "This artifact was saved with scikit-learn 1.6.1; "
            f"the active environment has {sklearn.__version__}. "
            "Use the package versions in requirements.txt before loading it."
        )
    data = pd.read_csv(BASE / "Booking_Snapshots.csv", encoding="utf-8-sig")
    models = joblib.load(BASE / "best_horizon_models.joblib")
    if not isinstance(models, dict) or set(models) != set(HORIZONS):
        raise TypeError("Expected the saved horizon-specific model dictionary")

    feature_columns = [column for column in data.columns if column not in EXCLUDED]
    test = data[data["Split"].eq("Test")]
    expected = pd.read_csv(BASE / "model_comparison_metrics.csv")

    for horizon in HORIZONS:
        sample = test[test["Forecast_Horizon_Category"].eq(horizon)]
        actual = sample["Actual_Passengers"].to_numpy()
        predicted = models[horizon].predict(make_features(sample, feature_columns))
        observed = expected[
            expected["Model"].eq("HGB_horizon")
            & expected["Set"].eq("Test")
            & expected["Horizon"].eq(horizon)
        ].iloc[0]
        measured = np.array(
            [
                mean_absolute_error(actual, predicted),
                mean_squared_error(actual, predicted) ** 0.5,
                r2_score(actual, predicted),
            ]
        )
        reference = np.array([observed["MAE"], observed["RMSE"], observed["R2"]])
        if not np.allclose(measured, reference, atol=1e-4):
            raise AssertionError(
                f"{horizon} does not match the saved held-out metrics: "
                f"{measured} != {reference}"
            )
        print(
            f"{horizon}: rows={len(sample)}, MAE={measured[0]:.4f}, "
            f"RMSE={measured[1]:.4f}, R2={measured[2]:.4f} — matched"
        )

    print("All saved horizon models reproduced the supplied held-out test metrics.")


if __name__ == "__main__":
    main()
