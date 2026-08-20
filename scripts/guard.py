#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""html-share 看门狗（guard）— 独立守护进程，检测 server.js 是否存活，
进程崩溃/被 kill 时自动拉起。

零第三方依赖（仅标准库）。Windows 环境。

用法：
  guard.py start     # 开启自动重启守护（后台常驻，10s 轮询）
  guard.py stop      # 关闭自动重启（只停守护，不杀已运行的服务）
  guard.py status    # 查看守护状态

输出均为 JSON（stdout）。exit code: 0=成功, 1=业务失败。
"""
import json
import os
import socket
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # D:/Tool/html-share
DATA = os.path.join(BASE, "data")
NODE = "C:/Program Files/nodejs/node.exe"
SERVER = os.path.join(BASE, "server.js")

PID_FILE = os.path.join(DATA, "guard.pid")     # 看门狗自身 PID
STATE_FILE = os.path.join(DATA, "guard.json")  # 状态/统计
STOP_FILE = os.path.join(DATA, "guard.stop")   # 停止标记
LOG_FILE = os.path.join(DATA, "guard.log")     # 运行日志
POLL_INTERVAL = 10  # 秒
TASK_NAME = "html-share-guard"  # 计划任务名（守护由计划任务托管，独立会话常驻）

# 是否输出中文可读结果（--human）。默认 False 输出 JSON，供 share.py 程序调用。
HUMAN = False

# Windows 下创建脱离父进程的独立进程
DETACHED = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)


def _log(msg):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write("%s  %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg))
    except OSError:
        pass


def _admin_port():
    """从 config.json 读 adminPort，默认 8787。"""
    try:
        with open(os.path.join(DATA, "config.json"), encoding="utf-8") as f:
            cfg = json.load(f)
        return int(cfg.get("adminPort", 8787))
    except (OSError, ValueError, json.JSONDecodeError):
        return 8787


def _port_alive(port, timeout=2.0):
    """socket 探测 127.0.0.1:port，成功返回 True。"""
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=timeout):
            return True
    except OSError:
        return False


def _node_has_server():
    """兜底：检测是否有 node 进程运行 server.js（wmic 查询 CommandLine）。"""
    try:
        out = subprocess.run(
            ["wmic", "process", "where", "name='node.exe'", "get", "CommandLine"],
            capture_output=True, timeout=6, creationflags=0x08000000,
            encoding="utf-8", errors="replace",
        ).stdout
        return "server.js" in out
    except Exception:
        return False


def server_alive():
    """server 是否存活：先端口探测，失败再兜底查进程。"""
    if _port_alive(_admin_port()):
        return True
    return _node_has_server()


def _write_state(**kw):
    try:
        st = {}
        if os.path.exists(STATE_FILE):
            try:
                with open(STATE_FILE, encoding="utf-8") as f:
                    st = json.load(f)
            except (OSError, json.JSONDecodeError):
                st = {}
        st.update(kw)
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(st, f, ensure_ascii=False, indent=2)
    except OSError:
        pass


def _read_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}


def _emit(out):
    """根据 HUMAN 输出 JSON 或中文可读文本（out 可含 _human 字段）。"""
    if HUMAN:
        human = out.get("_human")
        if human:
            if isinstance(human, str):
                human = human.split("\n")
            for ln in human:
                print(ln)
    else:
        print(json.dumps(out, ensure_ascii=False))


def _task_exists():
    """检测计划任务是否已注册。"""
    try:
        r = subprocess.run(["schtasks", "/Query", "/TN", TASK_NAME],
                           capture_output=True, timeout=8, encoding="utf-8", errors="replace")
        return r.returncode == 0
    except Exception:
        return False


def _task_register():
    """注册计划任务：以守护进程自身运行 _daemon（无开机触发器，仅手动触发）。"""
    # 若已存在则先删除
    if _task_exists():
        subprocess.run(["schtasks", "/Delete", "/TN", TASK_NAME, "/F"],
                       capture_output=True, timeout=8)
    try:
        r = subprocess.run(
            ["schtasks", "/Create", "/TN", TASK_NAME, "/TR",
             '"%s" "%s" _daemon' % (sys.executable, os.path.abspath(__file__)),
             "/SC", "ONCE", "/ST", "00:00", "/RU", "SYSTEM", "/F"],
            capture_output=True, timeout=15, encoding="utf-8", errors="replace",
        )
        return r.returncode == 0
    except Exception:
        return False


def _task_run():
    """手动触发计划任务（立即运行守护）。"""
    try:
        subprocess.run(["schtasks", "/Run", "/TN", TASK_NAME],
                       capture_output=True, timeout=8)
    except Exception:
        pass


def _task_end():
    """结束计划任务实例（停止守护）。"""
    try:
        subprocess.run(["schtasks", "/End", "/TN", TASK_NAME],
                       capture_output=True, timeout=8)
    except Exception:
        pass


def _task_delete():
    """删除计划任务。"""
    if _task_exists():
        try:
            subprocess.run(["schtasks", "/Delete", "/TN", TASK_NAME, "/F"],
                           capture_output=True, timeout=8)
        except Exception:
            pass


def _pid_exists(pid):
    """检测 PID 对应的进程是否存在（Windows 用 tasklist）。"""
    try:
        out = subprocess.run(
            ["tasklist", "/FI", "PID eq %d" % pid],
            capture_output=True, timeout=6, creationflags=0x08000000,
            encoding="utf-8", errors="replace",
        ).stdout
        return str(pid) in out
    except Exception:
        # 兜底
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False


def _is_running():
    """守护进程是否在跑：计划任务存在 + 有存活 PID 文件。"""
    if not _task_exists():
        return False
    if not os.path.exists(PID_FILE):
        return False
    try:
        pid = int(open(PID_FILE, encoding="utf-8").read().strip())
    except (OSError, ValueError):
        return False
    return _pid_exists(pid)


def _launch_server():
    """拉起 server.js，返回是否成功。"""
    if not os.path.exists(NODE):
        _log("node 不存在: %s" % NODE)
        _write_state(last_error="node 不存在")
        return False
    try:
        subprocess.Popen(
            [NODE, SERVER],
            cwd=BASE,
            stdout=open(os.path.join(DATA, "server.out.log"), "a", encoding="utf-8", errors="replace"),
            stderr=subprocess.STDOUT,
            creationflags=DETACHED,
        )
        _log("已拉起 server.js")
        return True
    except Exception as e:
        _log("拉起 server.js 失败: %s" % e)
        _write_state(last_error=str(e))
        return False


def _guard_loop():
    """常驻轮询：检测到停止标记则退出；server 不在跑则拉起。"""
    _write_state(started_at=time.strftime("%Y-%m-%d %H:%M:%S"), last_check=time.strftime("%Y-%m-%d %H:%M:%S"))
    _log("看门狗启动")
    while True:
        try:
            if os.path.exists(STOP_FILE):
                try:
                    os.remove(STOP_FILE)
                except OSError:
                    pass
                _log("检测到停止标记，退出")
                _write_state(stopped_at=time.strftime("%Y-%m-%d %H:%M:%S"))
                break
            if not server_alive():
                _log("server 不在跑，尝试拉起")
                _launch_server()
                st = _read_state()
                _write_state(restarts=int(st.get("restarts", 0)) + 1,
                             last_crash_at=time.strftime("%Y-%m-%d %H:%M:%S"))
            _write_state(last_check=time.strftime("%Y-%m-%d %H:%M:%S"))
        except Exception as e:
            # 单次轮询异常不允许守护崩溃，记录后继续
            _log("轮询异常: %s" % e)
        time.sleep(POLL_INTERVAL)


def cmd_start(_args):
    if _is_running():
        pid = int(open(PID_FILE, encoding="utf-8").read().strip())
        _emit({"ok": True, "running": True, "pid": pid, "note": "看门狗已在运行",
               "_human": "✅ 看门狗已在运行（PID: %d）\n   自动重启守护已开启。" % pid})
        return 0
    # 清理可能残留的停止标记与旧 PID 文件，避免新守护读到旧值
    if os.path.exists(STOP_FILE):
        try:
            os.remove(STOP_FILE)
        except OSError:
            pass
    if os.path.exists(PID_FILE):
        try:
            os.remove(PID_FILE)
        except OSError:
            pass
    # 注册计划任务（SYSTEM 独立会话运行，不受会话回收影响）
    if not _task_register():
        _emit({"ok": False, "error": "注册计划任务失败（需管理员权限）",
               "_human": "❌ 注册计划任务失败，需要管理员权限。\n   请右键 guard-start.bat 选择「以管理员身份运行」。"})
        return 1
    # 触发任务，立即启动守护
    _task_run()
    # 等 PID 文件出现（守护进程写入自己的新 PID）
    for _ in range(30):
        time.sleep(0.3)
        if os.path.exists(PID_FILE):
            break
    if os.path.exists(PID_FILE):
        pid = int(open(PID_FILE, encoding="utf-8").read().strip())
        _emit({"ok": True, "running": True, "pid": pid,
               "note": "看门狗已启动（自动重启已开启，计划任务托管）",
               "_human": "✅ 看门狗已启动（计划任务托管）\n   自动重启已开启：服务崩溃或被关闭后约 %d 秒内自动拉起。\n   PID: %d" % (POLL_INTERVAL, pid)})
    else:
        _emit({"ok": True, "running": True,
               "note": "看门狗已启动（计划任务托管），等待 PID 写入",
               "_human": "✅ 看门狗已启动（计划任务托管），等待 PID 写入。"})
    return 0


def cmd_stop(_args):
    if not _is_running():
        # 清理残留标记与任务
        if os.path.exists(STOP_FILE):
            try:
                os.remove(STOP_FILE)
            except OSError:
                pass
        _task_delete()
        _emit({"ok": True, "running": False, "note": "看门狗未运行，无需停止",
               "_human": "ℹ️ 看门狗未运行，无需停止。"})
        # 不杀 server（守护语义）
        return 0
    # 写停止标记 → 看门狗循环检测到即退出
    with open(STOP_FILE, "w", encoding="utf-8") as f:
        f.write("stop")
    # 结束计划任务实例（停止守护）
    _task_end()
    # 兜底：按 PID kill
    if os.path.exists(PID_FILE):
        try:
            pid = int(open(PID_FILE, encoding="utf-8").read().strip())
            subprocess.run(["taskkill", "/PID", str(pid), "/F"],
                           capture_output=True, timeout=6)
        except Exception:
            pass
    # 清理 PID 文件
    if os.path.exists(PID_FILE):
        try:
            os.remove(PID_FILE)
        except OSError:
            pass
    # 删除计划任务（守护已停，任务不再需要）
    _task_delete()
    _emit({"ok": True, "running": False,
           "note": "看门狗已停止（server 仍在运行，不再自动重启）",
           "_human": "✅ 看门狗已停止。\n   服务仍在运行，但不再自动重启。"})
    return 0


def cmd_status(_args):
    st = _read_state()
    running = _is_running()
    out = {
        "running": running,
        "serverAlive": server_alive(),
        "adminPort": _admin_port(),
        "pollInterval": POLL_INTERVAL,
    }
    if running:
        try:
            out["pid"] = int(open(PID_FILE, encoding="utf-8").read().strip())
        except (OSError, ValueError):
            out["pid"] = None
    out.update({k: st.get(k) for k in ("started_at", "last_check", "last_crash_at", "restarts", "stopped_at", "last_error") if st.get(k) is not None})

    # 中文可读组装
    lines = ["看门狗状态："]
    if running:
        lines.append("  守护进程：运行中（PID: %s）" % out.get("pid"))
    else:
        lines.append("  守护进程：未运行")
    lines.append("  服务存活：%s" % ("是" if out.get("serverAlive") else "否"))
    lines.append("  管理端口：%d" % out.get("adminPort", 8787))
    lines.append("  轮询间隔：%d 秒" % out.get("pollInterval", POLL_INTERVAL))
    for k, label in (("started_at", "启动时间"), ("last_check", "上次检查"),
                     ("last_crash_at", "上次崩溃"), ("restarts", "重启次数"),
                     ("stopped_at", "停止时间"), ("last_error", "最近错误")):
        if out.get(k) is not None:
            lines.append("  %s：%s" % (label, out.get(k)))
    out["_human"] = "\n".join(lines)
    _emit(out)
    return 0


def main():
    global HUMAN
    argv = sys.argv[1:]
    if "--human" in argv:
        HUMAN = True
        argv = [a for a in argv if a != "--human"]
    if not argv:
        _emit({"ok": False, "error": "用法: guard.py start|stop|status [--human]"})
        return 1
    cmd = argv[0].lower()
    # 守护子进程自身：写入 PID 后进入常驻循环
    if cmd == "_daemon":
        try:
            # 确保工作目录正确（计划任务/独立会话运行）
            os.chdir(BASE)
            # 启动时清理残留停止标记，确保真正进入守护
            if os.path.exists(STOP_FILE):
                try:
                    os.remove(STOP_FILE)
                except OSError:
                    pass
            with open(PID_FILE, "w", encoding="utf-8") as f:
                f.write(str(os.getpid()))
            _guard_loop()
        except Exception as e:
            _log("守护进程异常退出: %s" % e)
            try:
                if os.path.exists(PID_FILE):
                    os.remove(PID_FILE)
            except OSError:
                pass
        return 0
    if cmd == "start":
        return cmd_start(None)
    if cmd == "stop":
        return cmd_stop(None)
    if cmd == "status":
        return cmd_status(None)
    print(json.dumps({"ok": False, "error": "未知命令: %s (用法 start|stop|status)" % cmd}, ensure_ascii=False))
    return 1


if __name__ == "__main__":
    sys.exit(main())