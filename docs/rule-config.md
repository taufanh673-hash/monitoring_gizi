# Konfigurasi versi aturan gizi

Aturan disimpan sebagai JSON pada `rule_versions.config_json`. Admin menerbitkan versi baru melalui halaman **Versi Aturan Rumus**. Versi yang telah diterbitkan bersifat immutable; koreksi dibuat dengan menerbitkan versi baru yang berlaku setelah versi terdahulu.

> Nilai ambang pada D02 dan D04 di PRD masih keputusan terbuka. Kerangka berikut menerangkan bentuk data, bukan rekomendasi klinis. Jangan menerbitkan nilai contoh atau placeholder sebagai aturan operasional.

## Bentuk konfigurasi

```json
{
  "bmi_categories": [
    { "label": null, "min": null, "max": null }
  ],
  "anomaly": {
    "method": "change_percent",
    "threshold": null
  },
  "risk_score": {
    "missing_metric_policy": "block",
    "factors": [
      { "metric_code": "anomaly", "operator": "truthy", "weight": null }
    ],
    "bands": [
      {
        "min": null,
        "max": null,
        "label": null,
        "priority": null,
        "sla_days": null,
        "follow_up": null
      }
    ]
  },
  "data_completeness_fields": ["height_cm", "weight_kg"]
}
```

Semua `null` adalah placeholder format dan membuat konfigurasi ini **tidak valid**. Server menolak menerbitkannya sampai nilai disetujui dimasukkan.

## Validasi server

- BMI menggunakan rentang berurutan mulai dari 0; `max` pada kategori terakhir harus `null`.
- Metode anomali yang didukung: `change_percent`, `modified_z_score`, atau `iqr`. `threshold` wajib positif dan harus mengikuti keputusan D04.
- Faktor risk score memakai `metric_code`, operator (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `truthy`), pembanding bila diperlukan, dan bobot. Bobot total harus 100. Metrik yang didukung: BMI, kategori BMI, BMR, TDEE, perubahan berat, rasio lingkar pinggang/tinggi, tren, dan anomali.
- `missing_metric_policy` wajib dipilih: `block` menahan kalkulasi risiko ketika faktor belum tersedia; `zero_contribution` mencatat faktor yang belum tersedia dan memberi kontribusi nol secara transparan pada breakdown.
- Band risk score harus mencakup 0–100 tanpa celah, mempunyai label, prioritas (`low`, `medium`, `high`, `urgent`), SLA dalam hari, dan flag `follow_up`.
- `data_completeness_fields` hanya menerima metrik pengukuran, dan wajib mencakup `height_cm` dan `weight_kg`.

## Rumus dasar

CalculationService memakai BMI, Mifflin-St Jeor, TDEE dari faktor aktivitas yang diizinkan SRS, perubahan berat terhadap pemeriksaan final sebelumnya, waist-to-height ratio, moving average, dan regresi linear. Tinggi/berat tidak valid menahan finalisasi. Metrik yang membutuhkan data historis atau atribut karyawan yang belum tersedia disimpan sebagai `unavailable` dengan alasan pada `breakdown_json`.

Finalisasi menyimpan seluruh hasil, referensi versi aturan, antrean follow-up bila aturan memicu, dan audit dalam satu transaksi. Pemeriksaan tetap draft bila risk score tidak dapat dihitung.
