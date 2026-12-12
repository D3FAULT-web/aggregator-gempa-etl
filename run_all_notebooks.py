"""
Skrip bantu untuk menjalankan seluruh 6 notebook secara berurutan dari terminal
setelah kontainer Docker aktif (`docker compose up -d --build`).

Contoh pemakaian:
    python run_all_notebooks.py
"""
import subprocess
import sys
from pathlib import Path

NOTEBOOKS = [
    "notebooks/00_infrastruktur_dan_kanal.ipynb",
    "notebooks/01_extract_dan_dataset.ipynb",
    "notebooks/02_transform.ipynb",
    "notebooks/03_load.ipynb",
    "notebooks/04_benchmark.ipynb",
    "notebooks/05_hasil_akhir.ipynb",
]


def main() -> None:
    root = Path(__file__).resolve().parent
    for nb in NOTEBOOKS:
        nb_path = root / nb
        print(f"\n>>> Menjalankan {nb} ...")
        cmd = [
            sys.executable, "-m", "jupyter", "nbconvert",
            "--to", "notebook",
            "--execute",
            "--inplace",
            "--ExecutePreprocessor.timeout=1800",
            str(nb_path),
        ]
        subprocess.run(cmd, cwd=str(root), check=True)
        print(f"<<< Selesai: {nb}")
    print("\nSemua 6 notebook berhasil dijalankan dan output-nya tersimpan.")


if __name__ == "__main__":
    main()
