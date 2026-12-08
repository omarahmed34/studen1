"""
مقارنة سريعة: تنبؤ بالعدد مباشرة مقابل تنبؤ بنسبة الحضور (attendance = actual / booked).
Usage: python tools/ml_ratio_check.py
"""
import sys, io, warnings
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
warnings.filterwarnings('ignore')
import importlib.util, numpy as np, pandas as pd
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.linear_model import RidgeCV
from xgboost import XGBRegressor

spec = importlib.util.spec_from_file_location(
    'h', 'C:/xampp/htdocs/studen1/tools/ml_headroom_check.py')
h = importlib.util.module_from_spec(spec); spec.loader.exec_module(h)

df = h.engineer(h.load())
df['route_o'] = df['route']
cats = pd.get_dummies(df[h.CATS], drop_first=True)
df = pd.concat([df.drop(columns=h.CATS), cats], axis=1)
df = df.fillna(df.median(numeric_only=True))
tr, te = df[df.dt < h.SPLIT], df[df.dt >= h.SPLIT]
F = h.BASE + list(cats.columns) + ['dep_min', 'dow', 'month', 'week', 'is_weekend',
                                  'tod_sin', 'tod_cos', 'dow_sin', 'dow_cos',
                                  'fill_booked', 'cancel_rate', 'late_share', 'vel_6h', 'days_to_exam']
F += [c for c in df.columns if c.startswith('te_')]
Y = h.Y
Xtr, Xte, btr, bte = tr[F], te[F], tr['booked_students'], te['booked_students']


def score(tag, p):
    p = np.clip(p, 0, None)
    print(f'{tag:36s} MAE={mean_absolute_error(te[Y], p):.3f}  '
          f'R2={r2_score(te[Y], p):.3f}  ±3={100*np.mean(np.abs(te[Y]-p) <= 3):.1f}%')
    return mean_absolute_error(te[Y], p)


def xgb(**kw):
    return XGBRegressor(n_estimators=600, learning_rate=0.05, max_depth=6, subsample=0.9,
                        colsample_bytree=0.8, tree_method='hist', random_state=7, n_jobs=4, **kw)


print(f'train={len(tr)} test={len(te)}  features={len(F)}\n')
m_count = xgb().fit(Xtr, tr[Y])
score('A) العدد مباشرة (reg:squarederror)', m_count.predict(Xte))
m_pois = xgb(objective='count:poisson').fit(Xtr, tr[Y])
score('B) العدد مباشرة (Poisson)', m_pois.predict(Xte))

ratio = (tr[Y] / tr['booked_students'].clip(lower=1)).clip(0, 1.5)
m_ratio = xgb().fit(Xtr, ratio)
score('C) نسبة الحضور × booked', m_ratio.predict(Xte) * bte)

r_ridge = RidgeCV(alphas=np.logspace(-3, 3, 25)).fit(Xtr, tr[Y]).predict(Xte)
score('D) Ridge خطي', r_ridge)
score('E) مزج Poisson + Ridge (0.6/0.4)', 0.6 * m_pois.predict(Xte) + 0.4 * r_ridge)
score('F) مزج Poisson + Ratio + Ridge', (m_pois.predict(Xte) + m_ratio.predict(Xte) * bte + r_ridge) / 3)
score('G) مزج Poisson + Ratio (0.5/0.5)', 0.5 * m_pois.predict(Xte) + 0.5 * m_ratio.predict(Xte) * bte)

naive = mean_absolute_error(te[Y], bte)
print(f'\nمرجع: booked مباشرة = {naive:.3f} MAE | متوسط فعلي الاختبار = {te[Y].mean():.2f}')
print(f'نسبة الحضور في الاختبار: mean={float((te[Y] / te["booked_students"].clip(lower=1)).mean()):.3f} '
      f'std={float((te[Y] / te["booked_students"].clip(lower=1)).std()):.3f}')
print(f'attendance في التدريب خارج مدى التدريب تمامًا؟ '
      f'{int(((te[Y] / te["booked_students"].clip(lower=1)) > ratio.max()).sum())} صف')
