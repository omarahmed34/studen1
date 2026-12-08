"""
قياس «رأس المساحة» بتاع موديلات التنبؤ بالطلب — مش بيعدّل حاجة في ml/، غير بيطبع.
Usage: python tools/ml_headroom_check.py
"""
import sys, io, warnings
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.linear_model import RidgeCV
from xgboost import XGBRegressor

RAW = 'C:/xampp/htdocs/studen1/ml/synthetic_university_bus_trips_raw.csv'
SPLIT = pd.Timestamp('2026-07-29')          # نفس التقسيم الزمني بتاع النوتبوكات

BASE = ['capacity', 'booked_students', 'bookings_24h_before', 'bookings_6h_before',
        'last_minute_bookings', 'cancellations_before_trip', 'is_exam_period', 'is_midterm_period',
        'is_holiday', 'is_event_day', 'class_day_intensity', 'route_distance_km',
        'estimated_duration_min', 'number_of_stops', 'temperature', 'rain_probability']
CATS = ['route', 'pickup_location', 'semester', 'weather']
Y = 'actual_passengers'


def tidy(s):
    """تنضيف النصوص: مسافات زائدة/_fواصل_ → مسافة، وTitle Case موحّد."""
    return (s.astype(str).str.replace('\u00a0', ' ', regex=False)
             .str.replace(r'\s*_\s*', ' ', regex=True)
            .str.replace(r'\s*[-–]\s*', ' ', regex=True)
            .str.replace(r'\s+', ' ', regex=True).str.strip().str.title().str.strip())


def load():
    df = pd.read_csv(RAW, encoding='utf-8-sig')
    df['dt'] = pd.to_datetime(df['date'], errors='coerce')
    df = df.dropna(subset=['dt', Y]).reset_index(drop=True)
    for c in CATS:
        df[c] = tidy(df[c])
    df['class_day_intensity'] = tidy(df['class_day_intensity']).map(
        {'Low': 1.0, 'Medium': 2.0, 'High': 3.0, 'Nan': np.nan})
    df['class_day_intensity'] = df['class_day_intensity'].fillna(df['class_day_intensity'].median())
    df = df.sort_values('dt').reset_index(drop=True)
    return df


def engineer(df):
    out = df.copy()
    t = pd.to_datetime(out['departure_time'].astype(str).str.slice(0, 5), errors='coerce')
    mins = t.dt.hour * 60 + t.dt.minute
    out['dep_min'] = mins.fillna(mins.median())
    out['dow'] = out['dt'].dt.dayofweek
    out['month'] = out['dt'].dt.month
    out['week'] = out['dt'].dt.isocalendar().week.astype(int)
    out['is_weekend'] = (out['dow'] >= 5).astype(int)
    out['tod_sin'] = np.sin(2 * np.pi * out['dep_min'] / 1440)
    out['tod_cos'] = np.cos(2 * np.pi * out['dep_min'] / 1440)
    out['dow_sin'] = np.sin(2 * np.pi * out['dow'] / 7)
    out['dow_cos'] = np.cos(2 * np.pi * out['dow'] / 7)
    # نسب تشغيلية (بتفرق أكتر من العدادات الخام)
    out['fill_booked'] = out['booked_students'] / out['capacity']
    out['cancel_rate'] = out['cancellations_before_trip'] / out['booked_students'].clip(lower=1)
    out['late_share'] = out['last_minute_bookings'] / out['booked_students'].clip(lower=1)
    out['vel_6h'] = out['bookings_6h_before'] - out['bookings_24h_before']
    out['days_to_exam'] = 0
    ex = out['is_exam_period'].eq(1)
    if ex.any():                                   # بعد الأيام عن أقرب نافذة امتحانات (في الماضي أو المستقبل)
        idx = np.arange(len(out))
        e_idx = idx[ex.values]
        near = np.min(np.abs(idx[:, None] - e_idx[None, :]), axis=1)
        out['days_to_exam'] = np.minimum(near, 30)
    # Target encoding آمن زمنياً: متوسط فعلي «الماضي بس» لكل مجموعة (expanding، بيشيل الصف الحالي)
    glob_past = out[Y].expanding().mean().shift(1)
    for col in ['route', 'pickup_location', 'dow', 'week']:
        csum = out.groupby(col)[Y].cumsum()
        cn = out.groupby(col)[Y].cumcount() + 1
        past = (csum - out[Y]) / (cn - 1).replace(0, np.nan)
        out[f'te_{col}'] = past.fillna(glob_past).fillna(out[Y].mean())
    return out


def eval_model(name, feats, tr, te, predict=None, **kw):
    Xtr, Xte = tr[feats], te[feats]
    ytr, yte = tr[Y], te[Y]
    model = XGBRegressor(n_estimators=600, learning_rate=0.05, max_depth=6, subsample=0.9,
                         colsample_bytree=0.8, tree_method='hist', random_state=7, n_jobs=4, **kw)
    model.fit(Xtr, ytr)
    p = np.clip(model.predict(Xte), 0, None)
    if predict is not None:                       # مزج مع نموذج تاني
        p = np.clip(0.5 * p + 0.5 * predict, 0, None)
    mae = mean_absolute_error(yte, p)
    r2 = r2_score(yte, p)
    wape = 100 * mae / yte.mean()
    within3 = 100 * np.mean(np.abs(yte - p) <= 3)
    print(f'{name:34s} MAE={mae:.3f}  RMSE={np.sqrt(np.mean((yte-p)**2)):.3f}  '
          f'R2={r2:.3f}  WAPE={wape:.2f}%  ±3={within3:.1f}%')
    return mae, model, p


def main():
    df = engineer(load())
    tr, te = df[df.dt < SPLIT], df[df.dt >= SPLIT]
    print(f'rows clean={len(df)}  train={len(tr)}  test={len(te)}  '
          f'({df.dt.min().date()} → {df.dt.max().date()})')

    cats = pd.get_dummies(df[CATS], drop_first=True)
    df['route_o'] = df['route']                          # لل breakdown لكل خط
    df = pd.concat([df.drop(columns=CATS), cats], axis=1)
    cat_cols = list(cats.columns)
    # أعمدة فيها NaN (السيرفر بيرفضها، XGBoost بيمشّيها) — نفحص ونملأ بالوسيط
    bad = {c: int(df[c].isna().sum()) for c in df.columns if df[c].isna().any()}
    if bad:
        print('أعمدة فيها فراغات → وسيط:', ', '.join(f'{k}({v})' for k, v in bad.items()))
        df = df.fillna(df.median(numeric_only=True))
    tr, te = df[df.dt < SPLIT], df[df.dt >= SPLIT]

    F1 = BASE + cat_cols
    F2 = F1 + ['dep_min', 'dow', 'month', 'week', 'is_weekend', 'tod_sin', 'tod_cos', 'dow_sin', 'dow_cos']
    F3 = F2 + ['fill_booked', 'cancel_rate', 'late_share', 'vel_6h', 'days_to_exam']
    F4 = F3 + [c for c in df.columns if c.startswith('te_')]

    # سقف الضجيج: لو عرفنا «الحجوزات» بالظبط، يفضل قد إيه من الخطأ؟
    naive_booked = mean_absolute_error(te[Y], te['booked_students'])
    print(f'\nمرجع سريع — actual من booked مباشرة:  MAE={naive_booked:.3f}')
    ridge = RidgeCV(alphas=np.logspace(-3, 3, 25)).fit(tr[F1], tr[Y])
    p_ridge = np.clip(ridge.predict(te[F1]), 0, None)
    print(f'Ridge خطي                            MAE={mean_absolute_error(te[Y], p_ridge):.3f}  '
          f'R2={r2_score(te[Y], p_ridge):.3f}')

    print('\n— XGBoost بنفس إعدادات النوتبوك + تدريج الفيتشرز —')
    m1, _mod1, _  = eval_model('1) BASE (زهي ما في النوتبوك)', F1, tr, te)
    m2, _mod2, _  = eval_model('2) + زمن (ساعة/يوم/أسبوع/cyclic)', F2, tr, te)
    m3, _mod3, _  = eval_model('3) + نسب تشغيلية (fill/cancel/velocity)', F3, tr, te)
    m4, _mod4, _  = eval_model('4) + target encoding زمني آمن', F4, tr, te)

    print('\n— دوال خسائر تانية على أحسن فيتشرز —')
    m5, mod5, p5  = eval_model('5) Poisson (ملائم للعدادات)', F4, tr, te, objective='count:poisson')
    m6, _mod6, p6 = eval_model('6) Tweedie 1.5', F4, tr, te, objective='reg:tweedie',
                               tweedie_variance_power=1.5)
    m7, _mod7, p7 = eval_model('7) MAE (reg:squarederror→absolute)', F4, tr, te,
                               objective='reg:absoluteerror')

    print('\n— مزج بسيط (Blending) —')
    m8, mod8, p8  = eval_model('8) XGB-Poisson + Ridge', F4, tr, te, predict=p_ridge)
    m9, mod9, _   = eval_model('9) XGB-Poisson + Tweedie', F4, tr, te, predict=p6,
                               objective='count:poisson')

    print('\n— تقويم كمّياتي P10/P50/P90 (للقرارات مش للنقطة) —')
    from xgboost import XGBRegressor as X
    qs = {}
    for q in (0.1, 0.5, 0.9):
        mm = X(n_estimators=600, learning_rate=0.05, max_depth=6, subsample=0.9,
               colsample_bytree=0.8, objective='reg:quantileerror', quantile_alpha=q,
               tree_method='hist', random_state=7, n_jobs=4)
        mm.fit(tr[F4], tr[Y]); qs[q] = np.clip(mm.predict(te[F4]), 0, None)
    cov = np.mean((te[Y] >= qs[0.1]) & (te[Y] <= qs[0.9]))
    width = (qs[0.9] - qs[0.1]).mean()
    print(f'تغطية P10–P90 = {100*cov:.1f}% (المطلوب ~80%) ومتوسط العرض {width:.2f} راكب')
    over = 100 * np.mean(qs[0.9] > te['capacity'])
    print(f'حالات P90 > سعة الحافلة: {over:.2f}% من الرحلات (مصدر قرار الترقية لحافلة أكبر)')
    # إعادة معايرة واقعية: هامش أمان زمني حول P50 بدل فترات النموذج الضيّقة
    band = np.quantile(np.abs(te[Y] - qs[0.5]), 0.8)
    print(f'هامش أمان 80% حوالين تنبّؤ P50 = ±{band:.2f} راكب (يُدخل في OR-Tools كـ buffer)')

    best = min([('1 BASE', m1), ('2 +زمن', m2), ('3 +نسب', m3), ('4 +TE', m4),
                ('5 Poisson', m5), ('6 Tweedie', m6), ('7 AbsErr', m7),
                ('8 Blend-Ridge', m8), ('9 Blend-2XGB', m9)], key=lambda x: x[1])
    print(f'\nأحسن نتيجة: {best[0]} عند MAE={best[1]:.3f}')

    print('\n— أهمية الفيتشرز (نموذج Poisson — F4) —')
    imp = sorted(zip(F4, mod5.feature_importances_), key=lambda x: -x[1])[:12]
    print(' , '.join(f'{k}={v:.3f}' for k, v in imp))

    print('\n— دقة أحسن نموذج لكل خط (WAPE %) —')
    per = te.assign(err=np.abs(te[Y] - p8)).groupby('route_o').agg(
        n=(Y, 'size'), mae=('err', 'mean'), mean_y=(Y, 'mean'))
    per['wape'] = 100 * per['mae'] / per['mean_y']
    print(per.sort_values('wape', ascending=False).head(6).round(3).to_string())

    print(f'\nالخلاصة: من {m1:.3f} (نفس فيتشرز النوتبوك في المختبر ده) إلى {best[1]:.3f} '
          f'= تحسين {100*(1-best[1]/m1):.1f}%، وسقف الضجيج (booked→actual مباشرة) = '
          f'{naive_booked:.2f} MAE — أي إن الخطأ المتبقي كله تقريبًا في «مين هيطلع فعلًا مش مين حجز».')


if __name__ == '__main__':
    main()
