import os
from pathlib import Path


def writable_path(path):
    """Keep nested scan cache and preview paths usable on Windows."""
    path = Path(path)
    if os.name != 'nt':
        return path
    absolute = str(path.absolute())
    if absolute.startswith('\\\\?\\'):
        return path
    if absolute.startswith('\\\\'):
        return Path('\\\\?\\UNC\\' + absolute[2:])
    return Path('\\\\?\\' + absolute)
