from setuptools import setup, find_namespace_packages

setup(
    name="cli-anything-wave",
    version="1.0.0",
    description="CLI para agentes: opera la API de Wave (biblioteca, playlists, fuentes, descargas, sesión, party)",
    packages=find_namespace_packages(include=["cli_anything.*"]),
    package_data={"cli_anything.wave": ["skills/*.md"]},
    install_requires=["click>=8.0.0", "prompt-toolkit>=3.0.0", "requests>=2.31.0"],
    extras_require={"test": ["pytest"]},
    entry_points={"console_scripts": ["cli-anything-wave=cli_anything.wave.wave_cli:main"]},
    python_requires=">=3.10",
)
