"""
One-shot wipe of legacy trading data + balance reset.
Run:  cd backend && ./venv/bin/python reset_game.py
"""

from config import db

INITIAL_BALANCE = 100_000


def wipe_collection(name: str) -> int:
    count = 0
    while True:
        docs = list(db.collection(name).limit(400).stream())
        if not docs:
            break
        for doc in docs:
            doc.reference.delete()
            count += 1
    return count


def main():
    print("🧹 Resetting StockGame data...")
    for col in ("orders", "positions", "globalLog"):
        n = wipe_collection(col)
        print(f"  deleted {n} docs from {col}")

    users = 0
    for doc in db.collection("users").stream():
        doc.reference.update({"balance": INITIAL_BALANCE, "watchlist": []})
        users += 1
    print(f"  reset {users} user balances to ₹{INITIAL_BALANCE:,}")
    print("✅ Done. Restart the backend so the engine reloads empty caches.")


if __name__ == "__main__":
    main()
