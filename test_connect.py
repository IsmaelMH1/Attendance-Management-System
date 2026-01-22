from zk import ZK

IP = "192.168.1.201"
PORT = 4370

zk = ZK(IP, port=PORT, timeout=10)
conn = None

try:
    conn = zk.connect()
    print("CONNECTED ✅")
    print("Device time:", conn.get_time())
    users = conn.get_users()
    print("Users:", len(users))
except Exception as e:
    print("FAILED ❌:", repr(e))
finally:
    if conn:
        conn.disconnect()
