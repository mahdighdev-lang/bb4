"""BB4 backend."""

import os

# numpy's math library (OpenBLAS) sets aside working memory for every CPU thread when it loads:
# about 500 MB on a 16-thread PC, for BB4's small vector sums that one thread does as fast.
# Before anything imports numpy; a value you set yourself wins.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
