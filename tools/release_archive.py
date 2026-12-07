#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Build and verify reproducible release archives and extension bundles without network access."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import os
import re
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path

EXCLUDED_PARTS = frozenset({
    ".git",
    ".mimosa",
    ".zcode",
    ".aws",
    ".agents",
    ".codex",
    ".ruff_cache",
    "__pycache__",
    "dist",
})

REQUIRED_TREE_PATHS = (
    "SECURITY.md",
    "studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml",
    "extensions/bordeaux-aura@hamza-gouda/stylesheet.css",
    "apps/neovim/bordeaux.lua",
    "apps/tmux/Bordeaux.conf",
    "apps/starship/Bordeaux.toml",
    "apps/bat/Bordeaux-Bordeaux.tmTheme",
    "apps/fzf/Bordeaux.sh",
)

EXTENSION_UUIDS = (
    "bordeaux-aura@hamza-gouda",
    "focus-keys@hamza-gouda",
)


def _project_name(repo: Path) -> str:
    if repo.name in ("tuf-control", "bordeaux-gnome"):
        return repo.name
    if (repo / "tokens/tokens.toml").is_file():
        return "bordeaux-gnome"
    raise ValueError("expected a TUF Control or Bordeaux GNOME repository")


def is_excluded_relpath(rel_posix: str) -> bool:
    parts = [p for p in rel_posix.strip("/").split("/") if p]
    if not parts:
        return False
    if any(part in EXCLUDED_PARTS for part in parts):
        return True
    if parts[-1].endswith(".pyc"):
        return True
    if len(parts) >= 2 and parts[0] == "studio" and parts[1] == "target":
        return True
    if len(parts) >= 2 and parts[0] == "docs" and parts[1] == "v2-previews":
        return True
    if parts[-1] == "gschemas.compiled":
        return True
    return False


def _normalize_tarinfo(info: tarfile.TarInfo, mtime: int) -> tarfile.TarInfo:
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = mtime
    if info.isdir():
        info.mode = 0o755
    elif info.isreg():
        info.mode = 0o755 if (info.mode & 0o111) else 0o644
    return info


def _write_reproducible_tar_gz(archive: Path, write_members) -> str:
    archive.parent.mkdir(parents=True, exist_ok=True)
    with archive.open("wb") as destination:
        with gzip.GzipFile(filename="", fileobj=destination, mode="wb", mtime=0, compresslevel=9) as gz:
            with tarfile.open(fileobj=gz, mode="w", format=tarfile.PAX_FORMAT) as tar:
                write_members(tar)
    with archive.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def build_archive(repo: Path, tag: str, output: Path) -> tuple[Path, str]:
    repo = repo.resolve()
    project = _project_name(repo)
    if not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ValueError("tag must be a vMAJOR.MINOR.PATCH version")
    ref = f"refs/tags/{tag}"
    subprocess.run(
        ["git", "rev-parse", "--verify", f"{ref}^{{commit}}"],
        cwd=repo,
        check=True,
        stdout=subprocess.DEVNULL,
    )
    ts_raw = subprocess.check_output(
        ["git", "show", "-s", "--format=%ct", f"{ref}^{{commit}}"],
        cwd=repo,
        text=True,
    ).strip()
    commit_mtime = int(ts_raw) if ts_raw.isdigit() else 0

    name = f"{project}-{tag[1:]}"
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"{name}.tar.gz"

    with tempfile.TemporaryFile() as source:
        subprocess.run(
            ["git", "archive", "--format=tar", f"--prefix={name}/", ref],
            cwd=repo,
            check=True,
            stdout=source,
        )
        source.seek(0)

        def _copy_filtered(tar_out: tarfile.TarFile) -> None:
            with tarfile.open(fileobj=source, mode="r:") as tar_in:
                for member in tar_in.getmembers():
                    rel = member.name[len(name) + 1 :] if member.name.startswith(f"{name}/") else member.name
                    if rel and rel != name and is_excluded_relpath(rel):
                        continue
                    data = None
                    if member.isreg():
                        extracted = tar_in.extractfile(member)
                        data = io.BytesIO(extracted.read()) if extracted is not None else io.BytesIO()
                    info = _normalize_tarinfo(member, commit_mtime)
                    tar_out.addfile(info, data)

        digest = _write_reproducible_tar_gz(archive, _copy_filtered)

    (output / "SHA256SUMS").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
    return archive, digest


def build_tree_archive(repo: Path, output: Path, version: str = "dev") -> tuple[Path, str]:
    repo = repo.resolve()
    project = _project_name(repo)
    name = f"{project}-{version}"
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"{name}.tar.gz"

    entries: list[Path] = []
    for root, dirs, files in os.walk(repo):
        rel_root = Path(root).relative_to(repo).as_posix()
        dirs[:] = sorted(
            d for d in dirs
            if not is_excluded_relpath(f"{rel_root}/{d}" if rel_root != "." else d)
        )
        for fname in sorted(files):
            rel = f"{rel_root}/{fname}" if rel_root != "." else fname
            if not is_excluded_relpath(rel):
                entries.append(Path(root) / fname)

    entries.sort(key=lambda p: p.relative_to(repo).as_posix())

    def _write_tree(tar_out: tarfile.TarFile) -> None:
        root_dir = tarfile.TarInfo(name)
        root_dir.type = tarfile.DIRTYPE
        tar_out.addfile(_normalize_tarinfo(root_dir, 0))
        seen_dirs: set[str] = {name}
        for path in entries:
            rel = path.relative_to(repo).as_posix()
            parts = rel.split("/")
            for i in range(1, len(parts)):
                dname = f"{name}/{'/'.join(parts[:i])}"
                if dname not in seen_dirs:
                    seen_dirs.add(dname)
                    dinfo = tarfile.TarInfo(dname)
                    dinfo.type = tarfile.DIRTYPE
                    tar_out.addfile(_normalize_tarinfo(dinfo, 0))
            if path.is_symlink():
                info = tarfile.TarInfo(f"{name}/{rel}")
                info.type = tarfile.SYMTYPE
                info.linkname = os.readlink(path)
                tar_out.addfile(_normalize_tarinfo(info, 0))
            else:
                info = tar_out.gettarinfo(str(path), arcname=f"{name}/{rel}")
                with path.open("rb") as fh:
                    tar_out.addfile(_normalize_tarinfo(info, 0), fh)

    digest = _write_reproducible_tar_gz(archive, _write_tree)
    (output / "SHA256SUMS").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
    return archive, digest


def build_extension_zips(repo: Path, output: Path) -> list[tuple[Path, str]]:
    repo = repo.resolve()
    output.mkdir(parents=True, exist_ok=True)
    results: list[tuple[Path, str]] = []
    fixed_dt = (2026, 1, 1, 0, 0, 0)

    for uuid in EXTENSION_UUIDS:
        ext_dir = repo / "extensions" / uuid
        if not ext_dir.is_dir():
            continue
        zip_path = output / f"{uuid}.shell-extension.zip"
        files: list[Path] = []
        for root, dirs, fnames in os.walk(ext_dir):
            rel_root = Path(root).relative_to(ext_dir).as_posix()
            dirs[:] = sorted(
                d for d in dirs
                if d not in EXCLUDED_PARTS and not (rel_root == "." and d == ".git")
            )
            for fname in sorted(fnames):
                if fname in {".gitignore", "gschemas.compiled"} or fname.endswith(".pyc"):
                    continue
                files.append(Path(root) / fname)
        files.sort(key=lambda p: p.relative_to(ext_dir).as_posix())

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            for fpath in files:
                rel = fpath.relative_to(ext_dir).as_posix()
                zi = zipfile.ZipInfo(filename=rel, date_time=fixed_dt)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o100644 << 16
                zf.writestr(zi, fpath.read_bytes())

        with zip_path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        results.append((zip_path, digest))
    return results


def _verify_tarball(archive: Path, prefix: str, required_paths: tuple[str, ...] = ()) -> None:
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        names = [m.name for m in members]
        if not names:
            raise AssertionError("archive is empty")
        for m in members:
            if m.uid != 0 or m.gid != 0:
                raise AssertionError(f"non-zero uid/gid on {m.name}: {m.uid}:{m.gid}")
            if not (m.name == prefix or m.name.startswith(prefix + "/")):
                raise AssertionError(f"unexpected path prefix: {m.name}")
            rel = m.name[len(prefix) + 1 :] if m.name.startswith(prefix + "/") else ""
            if rel and is_excluded_relpath(rel):
                raise AssertionError(f"forbidden artifact in archive: {m.name}")
        rel_set = {
            n[len(prefix) + 1 :]
            for n in names
            if n.startswith(prefix + "/")
        }
        for req in required_paths:
            if req not in rel_set:
                raise AssertionError(f"missing required archive path: {req}")


def run_check(repo: Path, tag: str | None) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        if tag:
            first, d1 = build_archive(repo, tag, tmp_path / "one")
            second, d2 = build_archive(repo, tag, tmp_path / "two")
            prefix = f"{_project_name(repo)}-{tag[1:]}"
            req: tuple[str, ...] = ()
        else:
            first, d1 = build_tree_archive(repo, tmp_path / "one", version="check")
            second, d2 = build_tree_archive(repo, tmp_path / "two", version="check")
            prefix = f"{_project_name(repo)}-check"
            req = REQUIRED_TREE_PATHS
        if first.read_bytes() != second.read_bytes() or d1 != d2:
            raise AssertionError("release archive build is not byte-for-byte reproducible")
        _verify_tarball(first, prefix, req)

        zips1 = build_extension_zips(repo, tmp_path / "ext1")
        zips2 = build_extension_zips(repo, tmp_path / "ext2")
        for (p1, zd1), (p2, zd2) in zip(zips1, zips2):
            if p1.read_bytes() != p2.read_bytes() or zd1 != zd2:
                raise AssertionError(f"extension bundle not reproducible: {p1.name}")
            with zipfile.ZipFile(p1) as zf:
                for zname in zf.namelist():
                    if is_excluded_relpath(zname):
                        raise AssertionError(f"forbidden artifact in {p1.name}: {zname}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", help="Existing release tag (vMAJOR.MINOR.PATCH)")
    parser.add_argument("--out", type=Path, default=Path("dist"))
    parser.add_argument("--extensions", action="store_true",
                        help="Also emit EGO-ready .shell-extension.zip bundles")
    parser.add_argument("--check", action="store_true",
                        help="Verify deterministic archive and extension builds without writing dist/")
    args = parser.parse_args(argv)
    repo = Path(__file__).resolve().parents[1]

    if args.check:
        run_check(repo, args.tag)
        print("release archive check ok")
        return

    if not args.tag:
        parser.error("--tag is required unless --check is set")

    archive, digest = build_archive(repo, args.tag, args.out)
    lines = [f"{digest}  {archive.name}\n"]
    print(f"{digest}  {archive}")
    if args.extensions:
        for zpath, zdigest in build_extension_zips(repo, args.out):
            lines.append(f"{zdigest}  {zpath.name}\n")
            print(f"{zdigest}  {zpath}")
        (args.out / "SHA256SUMS").write_text("".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
